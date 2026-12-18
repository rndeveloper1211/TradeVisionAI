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
) {
  const view = windowInfo(access);
  const { chart, feed, symbol } = access();
  if (primary !== null && view.resolution !== String(primary))
    throw Error(
      "Select " + primary + "m regular candlesticks for the strategy suite.",
    );
  const description = chart.symbolExt()?.description ?? "";
  if (!chart.exportData) throw Error("Named chart series unavailable.");
  const to = Math.floor(Date.now() / 1000);
  const from = Math.floor((to + 19800) / 86400) * 86400 + 13500 - 6 * 86400;
  let exportTimer: ReturnType<typeof setTimeout> | undefined;
  const { schema, data } = await Promise.race([
    chart.exportData({
      includeTime: true,
      includeSeries: true,
      includedStudies: [],
      from,
      to,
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
  const history = async (resolution: string, since: number) => {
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
                to,
                countBack:
                  (Math.ceil((to - since) / 86400) * 375) / Number(resolution),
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
                    .filter((b) => b.time >= since && b.time <= to),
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
  const [reference, minutes] = await Promise.all([
    history(view.resolution, from),
    lower && view.resolution !== "1"
      ? history("1", from + 6 * 86400)
      : undefined,
  ]);
  if (
    chart.symbol() !== symbol ||
    chart.resolution?.() !== view.resolution ||
    chart.chartType?.() !== 1 ||
    access().symbol !== symbol
  )
    throw Error("Chart changed during read.");
  return { symbol, description, view, bars, reference, minutes, from, to };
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
) {
  const byTime = new Map<number, Candle>();
  for (const row of rows) {
    const time = row.time > 1e11 ? row.time / 1000 : row.time;
    if (!Number.isSafeInteger(time) || time <= 0)
      throw Error(`${source}: invalid candle timestamp`);
    if (time < from || time + step > clock - 2) continue;
    const start = dayOpen(time),
      delta = time - start;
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
    if (delta % step || delta + step > 22500)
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
  return validateBars([...byTime.values()], clock - 2, step);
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
) {
  const live = await capture.verify(undefined, false, true);
  if (live.source !== "angel-one")
    throw Error("Open the active Angel One chart.");
  const raw = await live.wc.executeJavaScript(
    "(" +
      readSeries.toString() +
      ")(" +
      chartAccess.toString() +
      "," +
      chartWindow.toString() +
      "," +
      primary +
      "," +
      lower +
      ")",
  );
  const data = series.parse(raw);
  const after = await capture.verify();
  if (
    after.wc !== live.wc ||
    after.version !== live.version ||
    Math.abs(data.to - Date.now() / 1000) > 18
  )
    throw Error("Chart changed or response expired.");
  const step = Number(data.view.resolution) * 60;
  if (!step || step > 22500) throw Error("Unsupported intraday resolution.");
  const chartRows = data.bars.map((b) => ({
    ...b,
    time: b.time > 1e11 ? b.time / 1000 : b.time,
  }));
  const bars = normalizeAngelBars(
    chartRows,
    data.from,
    data.to,
    step,
    "Angel chart export",
  );
  const reference =
    data.reference &&
    normalizeAngelBars(
      data.reference,
      data.from,
      data.to,
      step,
      "Angel broker history",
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
