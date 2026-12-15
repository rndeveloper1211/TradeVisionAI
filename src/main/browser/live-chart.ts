import type { chartAccess } from "./daily-levels";
import type { chartWindow } from "./five-minute-patterns";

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
      const indices = schema
        .map((f, i) => (f.sourceType === "series" ? i : -1))
        .filter((i) => i >= 0)
        .slice(0, 4);
      for (const row of data) {
        const t = row[time]!;
        if (t > last && t + step <= now) {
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
  return { ...v, last, prices };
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
  const open = day * 86400 + 13500;
  // Allow the feed a short settlement delay. Historical views do not tick.
  const elapsed = Math.max(0, Math.min(22500, now - open - 2));
  const today = to >= open && from < open + 22500;
  const viewport = [
    symbol,
    resolution,
    Math.floor(from / step),
    to >= now - step ? "latest" : Math.floor(to / step),
  ];
  const tick = (seconds: number) => (today ? Math.floor(elapsed / seconds) : 0);
  const closeKey = JSON.stringify([...viewport, tick(step), last, ...prices]);
  return {
    feed:
      to < open
        ? "History"
        : now < open || now >= open + 22500
          ? "Closed"
          : last >= open && last + step <= now && now - last - step < step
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
    scalp: step === 60 || step === 300 ? closeKey : null,
  };
}
