import { z } from "zod";
import { chartAccess } from "./daily-levels";
import { chartWindow } from "./five-minute-patterns";
import type { Capture } from "../capture/capture";
import { indices } from "../../shared/indices";
import {
  compareBars,
  dayOpen,
  prices,
  validateBars,
  type Candle,
} from "../../shared/chart-strategies";

// Serialized into TradeOne. Only the active regular candlestick series is read.
async function readSeries(
  access: typeof chartAccess,
  windowInfo: typeof chartWindow,
  primary: number | null,
  lower: boolean,
  viewport = false,
  range?: { from: number; to: number },
  skipFeed = false,
) {
  if (range) {
    const before = windowInfo(access);
    const { chart, symbol } = access();
    if (!["1", "5"].includes(before.resolution))
      throw Error("Select 1m or 5m for strategy backtest.");
    const warmupOffset = 6 * 86400;
    if (chart.setVisibleRange) {
      await chart.setVisibleRange(
        {
          from: range.from,
          to: Math.min(range.to, Math.floor(Date.now() / 1000)),
        },
        { rejectByTimeout: 10000 },
      );
      if (
        chart.symbol() !== symbol ||
        chart.resolution?.() !== before.resolution
      )
        throw Error("Chart changed during date navigation.");
      // TradingView lazy-loads older bars asynchronously after setVisibleRange.
      // Wait for dataReady and stable bar count before exporting (up to 6s).
      if (chart.dataReady) {
        await new Promise<void>((resolve) => {
          const done = () => resolve();
          const timer = setTimeout(done, 2500);
          if (
            chart.dataReady!(() => {
              clearTimeout(timer);
              done();
            })
          ) {
            clearTimeout(timer);
            done();
          }
        });
      }
      if (chart.exportData) {
        let lastCount = -1;
        let stableTicks = 0;
        const deadline = Date.now() + 6000;
        while (Date.now() < deadline && stableTicks < 2) {
          try {
            const probe = await chart.exportData({
              includeTime: true,
              includeSeries: true,
              includedStudies: [],
              from: range.from - warmupOffset,
              to: Math.min(range.to, Math.floor(Date.now() / 1000)),
            });
            const count = probe.data.length;
            const firstTime =
              count > 0 && typeof probe.data[0]?.[0] === "number"
                ? probe.data[0]![0]!
                : Infinity;
            if (count === lastCount && count > 0) {
              stableTicks++;
            } else {
              lastCount = count;
              stableTicks = firstTime <= range.from ? 1 : 0;
            }
            if (stableTicks >= 2) break;
          } catch {
            // Stop waiting if the chart explicitly rejects history export
            break;
          }
          await new Promise((r) => setTimeout(r, 400));
        }
      }
    }
  }
  const view = windowInfo(access);
  const { chart, feed, symbol } = access();
  if (primary !== null && view.resolution !== String(primary))
    throw Error(
      "Select " + primary + "m regular candlesticks for the strategy suite.",
    );
  const description = chart.symbolExt()?.description ?? "";
  if (!chart.exportData) throw Error("Named chart series unavailable.");
  const to = Math.floor(Date.now() / 1000);
  const open = (t: number) => Math.floor((t + 19800) / 86400) * 86400 + 13500;
  const minutesPerBar = Number(view.resolution);
  const perDay = Math.ceil(375 / minutesPerBar);
  const warmupDays = viewport ? Math.max(6, 2 * Math.ceil(30 / perDay) + 2) : 6;
  const from =
    (range ? range.from : viewport ? open(view.from) : open(to)) -
    warmupDays * 86400;
  const until = range
    ? Math.min(to, range.to)
    : viewport
      ? Math.min(to, open(view.to) + 22500)
      : to;
  if (
    viewport &&
    (minutesPerBar > 375 ||
      until <= from ||
      (!range && open(view.to) - open(view.from) > 180 * 86400) ||
      Math.ceil((until - from) / 86400) * perDay > 15000)
  )
    throw Error(
      "Zoom in: viewport history supports up to 180 calendar days and 15,000 candles including warm-up.",
    );
  let exportTimer: ReturnType<typeof setTimeout> | undefined;
  const { schema, data } = await Promise.race([
    chart.exportData({
      includeTime: true,
      includeSeries: true,
      includedStudies: [],
      from,
      to: until,
    }),
    new Promise<never>((_, reject) => {
      exportTimer = setTimeout(
        () => reject(Error("Chart export timed out.")),
        5000,
      );
    }),
  ]).finally(() => clearTimeout(exportTimer));
  const positions = [
    schema.findIndex((f) => f.type === "time"),
    ...["open", "high", "low", "close", "volume"].map((name) =>
      schema.findIndex(
        (f) => f.sourceType === "series" && f.plotTitle?.toLowerCase() === name,
      ),
    ),
  ];
  if (positions.slice(0, 5).includes(-1))
    throw Error("Missing explicit time or OHLC fields.");
  const bars = data.map((r) => {
    const [time, open, high, low, close, volume] = positions.map((i) => r[i]);
    return { time, open, high, low, close, volume: volume ?? undefined };
  });
  if (viewport && bars.length > 15000)
    throw Error("Zoom in: too many chart candles.");
  const history = async (resolution: string, since: number, end = to) => {
    if (!feed?.getBars || !feed.resolveSymbol) return;
    return new Promise<typeof bars | undefined>((resolve) => {
      const timer = setTimeout(() => resolve(undefined), 10000);
      const fail = () => {
        clearTimeout(timer);
        resolve(undefined);
      };
      feed.resolveSymbol(
        symbol,
        (info) => {
          try {
            feed.getBars(
              info,
              resolution,
              {
                from: since,
                to: end,
                countBack:
                  Math.ceil((end - since) / 86400) *
                  Math.ceil(375 / Number(resolution)),
                firstDataRequest: false,
              },
              (rows) => {
                clearTimeout(timer);
                resolve(
                  rows
                    .map((b) => ({
                      time: b.time > 1e11 ? b.time / 1000 : b.time,
                      open: b.open,
                      high: b.high,
                      low: b.low,
                      close: b.close,
                      volume: b.volume,
                    }))
                    .filter((b) => b.time >= since && b.time <= end),
                );
              },
              fail,
            );
          } catch {
            fail();
          }
        },
        fail,
      );
    });
  };
  let reference: typeof bars | undefined;
  let minutes: typeof bars | undefined;
  // Direct REST references are requested in the main process.
  if (!skipFeed && viewport) {
    // Bound pages by candle count; fetch only chart-loaded date ranges.
    // An unavailable page does not masquerade as verified candles.
    const ranges: [number, number][] = [];
    const page = Math.max(1, Math.min(30, Math.floor(2500 / perDay))) * 86400;
    for (let cursor = from; cursor < until; cursor += page) {
      const end = Math.min(cursor + page, until);
      if (
        range ||
        bars.some((b) => {
          const t = b.time! > 1e11 ? b.time! / 1000 : b.time!;
          return t >= cursor && t < end;
        })
      )
        ranges.push([cursor, end]);
    }
    reference = [];
    let answered = false;
    for (let i = 0; i < ranges.length; i += 2) {
      if (Date.now() / 1000 - to > 20)
        throw Error("Viewport history timed out. Zoom in and retry.");
      const pages = await Promise.all(
        ranges.slice(i, i + 2).map(([a, b]) => history(view.resolution, a, b)),
      );
      for (const rows of pages)
        if (rows) {
          answered = true;
          reference.push(...rows);
        }
      if (reference.length > 15000)
        throw Error("Zoom in: too many broker candles.");
    }
    if (!answered) reference = undefined;
    const current = windowInfo(access);
    if (
      open(current.from) !== open(view.from) ||
      open(current.to) !== open(view.to)
    )
      throw Error("Chart viewport changed. Retry history.");
  } else if (!skipFeed) {
    [reference, minutes] = await Promise.all([
      history(view.resolution, from),
      lower && view.resolution !== "1"
        ? history("1", from + 6 * 86400)
        : undefined,
    ]);
  }
  if (
    chart.symbol() !== symbol ||
    chart.resolution?.() !== view.resolution ||
    chart.chartType?.() !== 1 ||
    access().symbol !== symbol
  )
    throw Error("Chart changed during read.");
  return {
    symbol,
    description,
    view,
    bars,
    reference,
    minutes,
    from,
    to,
    until,
  };
}
const candle = z.object({
  time: z.number(),
  open: z.number(),
  high: z.number(),
  low: z.number(),
  close: z.number(),
  volume: z
    .number()
    .nullable()
    .optional()
    .transform((v) => v ?? undefined),
});
const series = z.object({
  symbol: z.string().min(1).max(100),
  description: z.string().max(100),
  view: z.object({
    from: z.number(),
    to: z.number(),
    resolution: z.string().regex(/^\d+$/),
  }),
  bars: z.array(candle).max(3000),
  reference: z.array(candle).max(3000).optional(),
  minutes: z.array(candle).max(375).optional(),
  from: z.number().int(),
  to: z.number().int(),
  until: z.number().int().optional(),
});
const viewportSeries = series.extend({
  bars: z.array(candle).max(15000),
  reference: z.array(candle).max(15000).optional(),
});

// Angel export and its datafeed can return seconds or milliseconds, exact
// duplicate rows and pre/post-market candles. Normalize only losslessly;
// never round an off-grid regular candle or choose between conflicting OHLC.
export function normalizeAngelBars(
  rows: Candle[],
  from: number,
  clock: number,
  step: number,
  source: string,
  allowShortClose = false,
) {
  const byTime = new Map<number, Candle>();
  for (const row of rows) {
    const time = row.time > 1e11 ? row.time / 1000 : row.time;
    if (!Number.isSafeInteger(time) || time <= 0)
      throw Error(`${source}: invalid candle timestamp`);
    const start = dayOpen(time);
    const close = allowShortClose
      ? Math.min(time + step, start + 22500)
      : time + step;
    if (time < from || close > clock - 2) continue;
    const delta = time - start;
    if (
      delta < 0 ||
      delta >= 22500 ||
      [0, 6].includes(new Date(start * 1000).getUTCDay())
    )
      continue;
    const stamp =
      new Date((time + 19800) * 1000)
        .toISOString()
        .slice(0, 16)
        .replace("T", " ") + " IST";
    if (delta % step || (!allowShortClose && delta + step > 22500))
      throw Error(`${source}: off-grid candle at ${stamp}`);
    if (
      prices.some((key) => !Number.isFinite(row[key]) || row[key] <= 0) ||
      row.high < Math.max(row.open, row.close) ||
      row.low > Math.min(row.open, row.close)
    )
      throw Error(`${source}: invalid OHLC at ${stamp}`);
    const existing = byTime.get(time);
    if (existing) {
      if (prices.some((key) => existing[key] !== row[key]))
        throw Error(`${source}: conflicting duplicate candle at ${stamp}`);
      if (existing.volume !== row.volume) delete existing.volume;
      continue;
    }
    byTime.set(time, {
      ...row,
      time,
      volume:
        row.volume !== undefined &&
        Number.isFinite(row.volume) &&
        row.volume >= 0
          ? row.volume
          : undefined,
    });
  }
  return allowShortClose
    ? [...byTime.values()].sort((a, b) => a.time - b.time)
    : validateBars([...byTime.values()], clock - 2, step);
}
export function identifyIndex(name: string) {
  const normalized = name.toUpperCase().replace(/[ -]/g, "");
  const aliases = [
    ["NIFTY", "NIFTY50"],
    ["BANKNIFTY", "NIFTYBANK"],
    ["FINNIFTY", "NIFTYFINANCIAL", "NIFTYFINSERVICE", "NIFTYFINANCIALSERVICES"],
    ["MIDCPNIFTY", "NIFTYMIDCAPSEL", "NIFTYMIDSELECT", "NIFTYMIDCAPSELECT"],
    ["SENSEX", "BSESENSEX", "SPBSESENSEX"],
    ["BANKEX", "BSEBANKEX", "SPBSEBANKEX"],
  ];
  const index = indices[aliases.findIndex((a) => a.includes(normalized))];
  if (!index) throw Error("Unrecognized index. Select a supported spot index.");
  return index;
}
export async function readVerifiedChart(
  capture: Capture,
  primary: number | null,
  lower: boolean,
  viewport = false,
  range?: { from: number; to: number },
  nativeBacktest = false,
  flashHistory?: "chart" | "indstocks",
) {
  const live = await capture.verify(
    undefined,
    nativeBacktest,
    !nativeBacktest,
    nativeBacktest,
  );
  if (live.source !== (flashHistory ? "ind-flash" : "angel-one"))
    throw Error("Open the selected broker chart.");
  const raw = await live.wc.executeJavaScript(
    "(" +
      readSeries.toString() +
      ")(" +
      (nativeBacktest
        ? "(()=>(" + chartAccess.toString() + ")(true," + !!flashHistory + "))"
        : chartAccess.toString()) +
      "," +
      chartWindow.toString() +
      "," +
      primary +
      "," +
      lower +
      "," +
      viewport +
      "," +
      JSON.stringify(range ?? null) +
      "," +
      (flashHistory === "indstocks") +
      ")",
  );
  const data = (viewport ? viewportSeries : series).parse(raw);
  const after = await capture.verify(
    undefined,
    nativeBacktest,
    false,
    nativeBacktest,
  );
  if (
    after.wc !== live.wc ||
    after.version !== live.version ||
    Math.abs(data.to - Date.now() / 1000) > (viewport ? 32 : 18)
  )
    throw Error("Chart changed or response expired.");
  const step = Number(data.view.resolution) * 60;
  if (!step || step > 22500) throw Error("Unsupported intraday resolution.");
  const chartRows = data.bars.map((b) => ({
    ...b,
    time: b.time > 1e11 ? b.time / 1000 : b.time,
  }));
  const within = (b: Candle) =>
    !viewport ||
    (b.time > 1e11 ? b.time / 1000 : b.time) < (data.until ?? data.to);
  const bars = normalizeAngelBars(
    chartRows.filter(within),
    data.from,
    data.to,
    step,
    flashHistory ? "Flash chart export" : "Angel chart export",
    viewport,
  );
  const reference =
    data.reference &&
    normalizeAngelBars(
      data.reference.filter(within),
      data.from,
      data.to,
      step,
      flashHistory ? "Flash broker history" : "Angel broker history",
      viewport,
    );
  const volumes = new Map(reference?.map((b) => [b.time, b.volume]));
  for (const b of bars) if (b.volume !== volumes.get(b.time)) delete b.volume;
  let minutes;
  try {
    minutes =
      data.minutes &&
      normalizeAngelBars(
        data.minutes,
        data.from,
        data.to,
        60,
        "Angel 1m history",
      );
  } catch {
    // Withhold SMC confirmation without discarding the verified primary series.
    minutes = undefined;
  }
  return {
    description: data.description,
    symbol: data.symbol,
    view: data.view,
    bars,
    reference,
    minutes,
    developing: chartRows.find(
      (b) =>
        b.time <= data.to &&
        b.time + step > data.to &&
        b.time >= dayOpen(data.to) &&
        b.time + step <= dayOpen(data.to) + 22500 &&
        (b.time - dayOpen(data.to)) % step === 0 &&
        prices.every((key) => Number.isFinite(b[key]) && b[key] > 0) &&
        b.high >= Math.max(b.open, b.close) &&
        b.low <= Math.min(b.open, b.close),
    ),
    asOf: data.to,
    comparison: reference ? compareBars(bars, reference) : undefined,
    legend: live.proof.ohlc,
    tab: live.current.tab.id,
  };
}
export async function readAngel(capture: Capture, primary = 5, lower = true) {
  const result = await readVerifiedChart(capture, primary, lower);
  return { ...result, index: identifyIndex(result.description) };
}
