import { session } from "./indstocks";
import type { chartAccess } from "./daily-levels";
import type { chartWindow } from "./five-minute-patterns";

// Explicit navigation only. A regular scan must respect a panned historical chart.
export async function latestChart(access: typeof chartAccess) {
  const { chart, symbol } = access();
  const resolution = chart.resolution?.();
  if (!chart.setVisibleRange || !resolution || !/^\d+$/.test(resolution))
    throw Error(
      "Use the chart's bottom-right >> button to return to the latest candle.",
    );
  const now = Math.floor(Date.now() / 1000);
  let day = Math.floor((now + 19800) / 86400);
  if (now <= day * 86400 + 13500) day--;
  while ([0, 6].includes(new Date(day * 86400000).getUTCDay())) day--;
  const open = day * 86400 + 13500;
  const to = Math.min(now, open + 22500);
  const from = Math.max(open, to - 120 * Number(resolution) * 60);
  chart.resetData?.();
  if (chart.dataReady)
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error("Chart data timed out. Retry Latest candles.")),
        10000,
      );
      const ready = () => {
        clearTimeout(timer);
        resolve();
      };
      if (chart.dataReady!(ready)) ready();
    });
  if (chart.symbol() !== symbol || chart.resolution?.() !== resolution)
    throw Error("Chart changed. Retry Latest candles.");
  await chart.setVisibleRange({ from, to }, { rejectByTimeout: 10000 });
  const view = chart.getVisibleRange?.();
  if (view && view.to < from)
    throw Error(
      "Only older history available. Check contract expiry and broker feed.",
    );
}

// Serialized into the chart. Poll a short tail to catch delayed bars even
// when the viewport stays fixed. Never use a forming candle's price as a key.
export async function liveWindow(
  access: typeof chartAccess,
  read: typeof chartWindow,
) {
  const v = read(access);
  const { chart } = access();
  const step = Number(v.resolution) * 60;
  const now = Math.floor(Date.now() / 1000);
  let last = 0;
  let prices: number[] = [];
  let ohlcVerified: boolean | undefined;
  if (chart.exportData && v.to >= now - step * 2) {
    try {
      const { schema, data } = await chart.exportData({
        includeTime: true,
        includeSeries: true,
        includedStudies: [],
        from: now - step * 4,
        to: now,
      });
      const time = schema.findIndex((f) => f.type === "time");
      const named = ["open", "high", "low", "close"].map((name) =>
        schema.findIndex(
          (f) =>
            f.sourceType === "series" && f.plotTitle?.toLowerCase() === name,
        ),
      );
      ohlcVerified = !named.includes(-1) && time >= 0;
      const indices = !named.includes(-1)
        ? named
        : schema
            .map((f, i) => (f.sourceType === "series" ? i : -1))
            .filter((i) => i >= 0)
            .slice(0, 4);
      for (const row of data) {
        const raw = row[time]!;
        const t = raw > 1e11 ? raw / 1000 : raw;
        // This function runs inside the chart without imported session helpers.
        const start = Math.floor((t + 19800) / 86400) * 86400 + 13500;
        const shortClose =
          (step === 1800 || step === 3600) && t === start + 21600;
        const close = shortClose ? start + 22500 : t + step;
        if (t > last && close <= now - 2) {
          last = t;
          prices = indices.map((i) => row[i]!);
        }
      }
    } catch {
      // Some TradeOne charts only expose the datafeed. Use the close clock below.
    }
  }
  if (chart.symbol() !== v.symbol || chart.resolution?.() !== v.resolution)
    throw Error("Chart changed during live check.");
  return {
    ...v,
    last,
    prices,
    ...(ohlcVerified === undefined ? {} : { ohlcVerified }),
  };
}

export function liveKeys(
  view: Awaited<ReturnType<typeof liveWindow>>,
  now: number,
) {
  const { symbol, resolution, from, to, last, prices } = view;
  if (
    typeof symbol !== "string" ||
    symbol.length > 150 ||
    !/^\d{1,4}$/.test(resolution) ||
    !Number(resolution) ||
    !Array.isArray(prices) ||
    prices.length > 4 ||
    ![from, to, last, ...prices].every(Number.isFinite)
  )
    throw Error("Invalid live chart response.");
  const step = Number(resolution) * 60;
  const day = Math.floor((now + 19800) / 86400);
  const { open, end, weekend } = session(now);
  // Allow the feed a short settlement delay. Historical views do not tick.
  const elapsed = Math.max(0, Math.min(22500, now - open - 2));
  const today = to >= open && from < open + 22500;
  const completed =
    elapsed === 22500 ? Math.ceil(elapsed / step) : Math.floor(elapsed / step);
  const latestExpected = open + Math.max(0, completed - 1) * step;
  const viewport = [
    symbol,
    resolution,
    Math.floor(from / step),
    to >= now - step ? "latest" : Math.floor(to / step),
  ];
  const tick = (seconds: number) =>
    today ? (seconds === step ? completed : Math.floor(elapsed / seconds)) : 0;
  const closeKey = JSON.stringify([...viewport, tick(step), last, ...prices]);
  const [o, h, l, c] = prices;
  const close = Math.min(last + step, end);
  const settled =
    view.ohlcVerified !== false &&
    !weekend &&
    last >= open &&
    last < end &&
    (last - open) % step === 0 &&
    (last + step <= end || step === 1800 || step === 3600) &&
    close <= now - 2;
  const validPrices =
    prices.length === 4 &&
    prices.every((price) => price > 0) &&
    h! >= Math.max(o!, c!) &&
    l! <= Math.min(o!, c!);
  const candle =
    settled && validPrices
      ? { time: close, open: o!, high: h!, low: l!, close: c! }
      : undefined;
  return {
    symbol,
    resolution,
    candle,
    historyRange: JSON.stringify([
      symbol,
      resolution,
      Math.floor((from + 19800) / 86400),
      Math.floor((to + 19800) / 86400),
    ]),
    historyClose: today
      ? JSON.stringify([day, tick(step), last, ...prices])
      : "historical",
    latestVisible: today && to >= Math.max(last, latestExpected),
    feed:
      to < open
        ? "History"
        : weekend || now < open || now >= open + 22500
          ? "Closed"
          : settled &&
              (prices.length === 1 ? prices[0]! > 0 : validPrices) &&
              now - close < step
            ? "LIVE"
            : "Waiting",
    bigbar: closeKey,
    sweep: closeKey,
    levels: JSON.stringify([symbol, day]),
    orb: JSON.stringify([
      symbol,
      resolution,
      Math.floor((from + 19800) / 86400),
      Math.floor((to + 19800) / 86400),
      tick(300),
      ...(step === 300 ? [last, ...prices] : []),
    ]),
    fvg: closeKey,
    structure: closeKey,
    scalp: step === 60 || step === 300 ? closeKey : null,
  };
}
