import { dayOpen, validateBars, type Candle } from "../chart-strategies";
import { aggregate } from "../research/indicators";
import {
  direction,
  type Direction,
  type DataStatus,
  type SpotInput,
} from "./types";
import { validateMarketConfig, type MarketConfig } from "./config";

const SESSION = 22_500;
export type Frame = Readonly<{
  minutes: number;
  bars: readonly Candle[];
  status: DataStatus;
  latestCloseSec: number | null;
  bias: Direction;
  volumeReliable: boolean;
}>;
export type MarketData = Readonly<{
  instrumentId: string;
  decisionSec: number;
  sessionOpenSec: number;
  status: DataStatus;
  reasons: readonly string[];
  frames: readonly Frame[];
  sessionVolumeReliable: boolean;
  priorSessionClose: number | null;
  priorSessionHigh: number | null;
  priorSessionLow: number | null;
  openingPrice: number | null;
}>;
const weekday = (open: number) =>
  ![0, 6].includes(new Date(open * 1000).getUTCDay());
function preceding(open: number): number {
  let t = open - 86400;
  while (!weekday(t)) t -= 86400;
  return t;
}
const complete = (
  bars: readonly Candle[],
  open: number,
  step: number,
  count: number,
) => bars.length === count && bars.every((b, i) => b.time === open + i * step);
const validVolume = (b: Candle) =>
  b.volume !== undefined && Number.isFinite(b.volume) && b.volume >= 0;

export function prepareMarketData(
  input: SpotInput,
  asOfSec: number,
  config: MarketConfig,
): MarketData {
  validateMarketConfig(config);
  if (!Number.isSafeInteger(asOfSec) || asOfSec <= 0 || asOfSec > 253402300799)
    throw new RangeError("asOfSec");
  if (
    typeof input.instrumentId !== "string" ||
    !input.instrumentId.trim() ||
    input.kind !== "SPOT_INDEX" ||
    ![1, 3, 5, 15].includes(input.baseMinutes) ||
    !["RELIABLE_SAME_INSTRUMENT", "UNAVAILABLE"].includes(
      input.volumeReliability,
    )
  )
    throw new RangeError("verified spot input required");
  const open = dayOpen(asOfSec);
  const step = input.baseMinutes * 60;
  const primaryStep = config.primaryMinutes * 60;
  const decisionSec =
    open +
    Math.max(
      0,
      Math.min(
        Math.floor((asOfSec - open) / primaryStep),
        Math.floor(SESSION / primaryStep),
      ),
    ) *
      primaryStep;
  const framesMinutes = [
    ...new Set([
      config.primaryMinutes,
      config.lowerMinutes,
      config.higherMinutes,
      ...config.additionalMinutes,
    ]),
  ].sort((a, b) => a - b);
  const fail = (status: DataStatus, reason: string): MarketData => ({
    instrumentId: input.instrumentId,
    decisionSec,
    sessionOpenSec: open,
    status,
    reasons: [reason],
    frames: [],
    sessionVolumeReliable: false,
    priorSessionClose: null,
    priorSessionHigh: null,
    priorSessionLow: null,
    openingPrice: null,
  });
  if (config.primaryMinutes % input.baseMinutes)
    return fail("INVALID_DATA", "PRIMARY_TIMEFRAME_UNAVAILABLE_FROM_BASE");
  if (!weekday(open) || asOfSec < open || asOfSec > open + SESSION)
    return fail("OUTSIDE_SESSION", "OUTSIDE_REGULAR_IST_SESSION");
  if (decisionSec === open)
    return fail("INSUFFICIENT_DATA", "NO_COMPLETED_PRIMARY_CANDLE");
  if (asOfSec - decisionSec > config.maxDecisionLagSec)
    return fail("STALE_CANDLES", "DECISION_LAG_EXCEEDED");

  let rows: Candle[];
  try {
    // Do not inspect the price or volume of future/developing bars.
    const prefix = input.candles.filter((b) => {
      if (!Number.isSafeInteger(b.time) || b.time <= 0)
        throw new RangeError("timestamp");
      return b.time + step <= decisionSec;
    });
    rows = validateBars(
      prefix.map((b) => ({
        time: b.time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume:
          input.volumeReliability === "RELIABLE_SAME_INSTRUMENT" &&
          validVolume(b)
            ? b.volume
            : undefined,
      })),
      decisionSec,
      step,
    );
    if (rows.some((b) => !weekday(dayOpen(b.time))))
      return fail("INVALID_DATA", "NON_REGULAR_SESSION_CANDLE");
  } catch {
    return fail("INVALID_DATA", "UNRELIABLE_OHLC_OR_TIMESTAMP");
  }
  const groups = new Map<number, Candle[]>();
  for (const b of rows) {
    const start = dayOpen(b.time);
    const group = groups.get(start) ?? [];
    group.push(b);
    groups.set(start, group);
  }
  const today = groups.get(open) ?? [];
  const count = (decisionSec - open) / step;
  const last = today.at(-1);
  if (!last || last.time !== decisionSec - step)
    return fail("STALE_CANDLES", "LATEST_REQUIRED_CANDLE_MISSING");
  if (!complete(today, open, step, count))
    return fail("MISSING_CANDLES", "SESSION_PREFIX_NOT_CONTIGUOUS");
  const priorOpen = preceding(open);
  const prior = groups.get(priorOpen) ?? [];
  const priorOK = complete(prior, priorOpen, step, SESSION / step);
  // Warm up only over complete adjacent weekday sessions; missing sessions reset.
  const blocks: Candle[][] = [today];
  let session = priorOpen;
  while (true) {
    const group = groups.get(session) ?? [];
    if (!complete(group, session, step, SESSION / step)) break;
    blocks.push(group);
    session = preceding(session);
  }
  const history = blocks.reverse().flat();
  const sessionVolumeReliable =
    input.volumeReliability === "RELIABLE_SAME_INSTRUMENT" &&
    today.every(validVolume) &&
    today.some((b) => (b.volume ?? 0) > 0);
  const frames: Frame[] = framesMinutes.map((minutes) => {
    if (minutes % input.baseMinutes !== 0)
      return {
        minutes,
        bars: [],
        status: "INSUFFICIENT_DATA",
        latestCloseSec: null,
        bias: "NEUTRAL",
        volumeReliable: false,
      };
    const bars = aggregate(history, minutes, input.baseMinutes);
    const latest = bars.at(-1);
    const expected =
      open + Math.floor((decisionSec - open) / (minutes * 60)) * minutes * 60;
    const latestCloseSec = latest ? latest.time + minutes * 60 : null;
    const ready = expected > open && latestCloseSec === expected;
    return {
      minutes,
      bars,
      status: ready ? "READY" : "INSUFFICIENT_DATA",
      latestCloseSec,
      bias: ready && latest ? direction(latest.close - latest.open) : "NEUTRAL",
      volumeReliable:
        ready &&
        sessionVolumeReliable &&
        bars.filter((b) => b.time >= open).every(validVolume),
    };
  });
  return {
    instrumentId: input.instrumentId,
    decisionSec,
    sessionOpenSec: open,
    status: "READY",
    reasons: [],
    frames,
    sessionVolumeReliable,
    priorSessionClose: priorOK ? prior.at(-1)!.close : null,
    priorSessionHigh: priorOK ? Math.max(...prior.map((b) => b.high)) : null,
    priorSessionLow: priorOK ? Math.min(...prior.map((b) => b.low)) : null,
    openingPrice: today[0]!.open,
  };
}
export function frameAt(data: MarketData, minutes: number): Frame | undefined {
  return data.frames.find((f) => f.minutes === minutes);
}
