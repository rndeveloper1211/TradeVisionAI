import { dayOpen, type Candle } from "../chart-strategies";
import { average, smooth } from "./indicators";
import {
  defaultFibV3,
  combo2FibV3,
  combo2Rules,
  fibV3Sessions,
  pineCleanRules,
  type FibV3Config,
} from "./fib-v3-config";
import type { Side } from "./model";

const levelNames = [
  "ORH",
  "ORL",
  "0.500",
  "L+0.618",
  "H-0.618",
  "L+1.618",
  "H-1.618",
  "OR open",
  "OR close",
  "PDH",
  "PDL",
  "PDC",
  "Swing H",
  "Swing L",
  "A",
  "B",
] as const;
const opposite = (side: Side): Side => (side === 1 ? -1 : 1);
const cePe = (side: Side) => (side === 1 ? "CE" : "PE");
const fibRatios = [-0.618, 0, 0.382, 0.5, 0.618, 0.786, 1, 1.618] as const;
const rejectionRatios = new Set([-0.618, 0.618, 1.618]);
const momentumRetest = "Price retested the broken level";

type Candidate = {
  side: Side;
  code: string;
  price: number;
  tip: number;
  rank: number;
  kind?: "rejection" | "momentum" | "retest";
  family?: "pdl" | "ema";
};

function combo2Setup(c: Candidate, setup: Candle, tick: number) {
  const family = c.code.split(" ")[0];
  if (family === "SWEEP" || family === "LH" || family === "PRE") return true;
  if (family !== "REJ") return false;
  const ticks = (price: number) => Math.round(price / tick);
  const range = ticks(setup.high) - ticks(setup.low);
  const wick =
    c.side === 1
      ? ticks(Math.min(setup.open, setup.close)) - ticks(setup.low)
      : ticks(setup.high) - ticks(Math.max(setup.open, setup.close));
  return range > 0 && 5 * wick >= 2 * range;
}
type LevelSkips = { ce?: number; pe?: number; until?: number };
type Trend = {
  pm: boolean;
  up: boolean;
  down: boolean;
  upVotes: number;
  downVotes: number;
  lateral: boolean;
};
type Break = { price: number; side: Side; index: number; far: number };
type Swing = { trigger: number; index: number };
type Range = {
  open: number;
  high: number;
  low: number;
  close: number;
  through: number;
};
type Exit = {
  labelPrice?: number;
  time: number;
  price: number;
  reason:
    | "Late"
    | "Late exit"
    | "Gap SL"
    | "BE"
    | "Cost SL"
    | "SL"
    | "T2"
    | "Target"
    | "Time";
  points: number;
  conflict: boolean;
};
export type FibV3Trade = {
  side: Side;
  kind?: Candidate["kind"];
  setup: string;
  sources?: string[];
  level: number;
  time: number;
  confirmed: number;
  entry: number;
  initialStop: number;
  stop: number;
  t1: number;
  t2: number;
  singleTarget?: true;
  labelPrice: number;
  bookedAt?: number;
  stopMovedAt?: number;
  exit?: Exit;
};
export type FibV3Event = { time: number; message: string };
export type FibV3Skipped = { time: number; setup: string; reason: string };
export type FibMomentumOnly = "FM-Base" | "FM-1.5R" | "FM-Trend";
export type FibV3ChartResult = {
  status: string;
  symbol?: string;
  resolution?: string;
  tick?: number;
  lastClose?: number;
  events?: FibV3Event[];
  latest?: FibV3Trade;
  recent?: FibV3Trade[];
  skipped?: FibV3Skipped[];
  metrics?: ReturnType<typeof runFibV3>["metrics"];
};

function makeIndicators() {
  const atr = smooth(14, 1 / 14);
  const diRange = smooth(14, 1 / 14);
  const plus = smooth(14, 1 / 14);
  const minus = smooth(14, 1 / 14);
  const adx = smooth(14, 1 / 14);
  const gain = smooth(14, 1 / 14);
  const loss = smooth(14, 1 / 14);
  let fast = NaN,
    slow = NaN;
  let previous: Candle | undefined;
  const atrs: number[] = [];
  return (bar: Candle) => {
    const refAtr = atrs.at(-1) ?? NaN;
    const baseline = atrs.length === 20 ? average(atrs) : NaN;
    const volatility =
      baseline > 0 ? Math.max(0.8, Math.min(1.5, refAtr / baseline)) : 1;
    const tr = previous
      ? Math.max(
          bar.high - bar.low,
          Math.abs(bar.high - previous.close),
          Math.abs(bar.low - previous.close),
        )
      : bar.high - bar.low;
    atrs.push(atr(tr));
    if (atrs.length > 20) atrs.shift();
    fast = Number.isFinite(fast) ? 0.2 * bar.close + 0.8 * fast : bar.close;
    slow = Number.isFinite(slow) ? (bar.close + 10 * slow) / 11 : bar.close;
    const change = bar.close - (previous?.close ?? NaN);
    const up = bar.high - (previous?.high ?? NaN);
    const down = (previous?.low ?? NaN) - bar.low;
    const rsiUp = gain(Math.max(change, 0)),
      rsiDown = loss(Math.max(-change, 0));
    const rsi = rsiDown === 0 ? 100 : 100 - 100 / (1 + rsiUp / rsiDown);
    const diTr = diRange(previous ? tr : NaN);
    const diUp = plus(previous ? (up > down && up > 0 ? up : 0) : NaN);
    const diDown = minus(previous ? (down > up && down > 0 ? down : 0) : NaN);
    const strength = adx(
      diTr > 0 ? (100 * Math.abs(diUp - diDown)) / (diUp + diDown || 1) : NaN,
    );
    previous = bar;
    return { fast, slow, rsi, adx: strength, diUp, diDown, refAtr, volatility };
  };
}

type Point = ReturnType<ReturnType<typeof makeIndicators>> &
  Candle & {
    width: number;
    body: number;
    lower: number;
    upper: number;
    clv: number;
    engulfUp: boolean;
    engulfDown: boolean;
    strongUp: boolean;
    strongDown: boolean;
    vwap: number;
  };

function manage(
  trade: FibV3Trade,
  bar: Candle,
  late: boolean,
  atCut: boolean,
  p: FibV3Config,
) {
  const { side, stop, entry, t1, t2, singleTarget } = trade;
  const gapStop = side * (bar.open - stop) <= 0;
  const openOne = side * (bar.open - t1) >= 0;
  const openTwo = side * (bar.open - t2) >= 0;
  const stopTouch = side === 1 ? bar.low <= stop : bar.high >= stop;
  const firstTouch = side === 1 ? bar.high >= t1 : bar.low <= t1;
  const finalTouch = side === 1 ? bar.high >= t2 : bar.low <= t2;
  const booked = trade.bookedAt !== undefined;
  const tookOne =
    !singleTarget &&
    !booked &&
    !late &&
    (openOne || (firstTouch && !stopTouch));
  const stopName = stop === entry ? "BE" : "SL";
  const targetName = singleTarget ? "Target" : "T2";
  let exit: Exit | undefined;
  if (late || gapStop || openTwo || stopTouch || finalTouch || atCut) {
    const reason = late
      ? "Late"
      : gapStop
        ? side * (bar.open - stop) < 0
          ? "Gap SL"
          : stopName
        : openTwo
          ? targetName
          : stopTouch
            ? stopName
            : finalTouch
              ? targetName
              : "Time";
    const price =
      late || gapStop
        ? bar.open
        : openTwo
          ? t2
          : stopTouch
            ? stop
            : finalTouch
              ? t2
              : bar.close;
    const part = booked || tookOne ? p.book / 100 : 0;
    const points =
      side * (part * (t1 - entry) + (1 - part) * (price - entry)) - p.cost;
    const conflict =
      !late &&
      !gapStop &&
      !openTwo &&
      stopTouch &&
      (finalTouch || (!booked && !openOne && firstTouch));
    exit = {
      reason,
      price,
      time: bar.time,
      points: Math.round(points * 1e8) / 1e8,
      conflict,
    };
  }
  return { tookOne, exit };
}

// Use chronological 1m fills while all strategy decisions remain on 5m closes.
export type FibV3ExecutionMinutes = Pick<ReadonlyMap<number, Candle>, "get">;

function alignedMinutes(bar: Candle, minutes?: FibV3ExecutionMinutes) {
  if (!minutes) return;
  const ordered: Candle[] = [];
  for (let offset = 0; offset < 300; offset += 60) {
    const minute = minutes.get(bar.time + offset);
    if (!minute || minute.time !== bar.time + offset) return;
    ordered.push(minute);
  }
  const matches = (a: number, b: number) => Math.abs(a - b) <= 1e-7;
  if (
    matches(ordered[0]!.open, bar.open) &&
    matches(ordered.at(-1)!.close, bar.close) &&
    matches(Math.max(...ordered.map((minute) => minute.high)), bar.high) &&
    matches(Math.min(...ordered.map((minute) => minute.low)), bar.low)
  )
    return ordered;
}

function manageCombo2(
  trade: FibV3Trade,
  bar: Candle,
  late: boolean,
  atCut: boolean,
  p: FibV3Config,
  minutes: Candle[],
) {
  let tookOne = false;
  for (const [index, minute] of minutes.entries()) {
    // The audited fill convention slips a stop gap only at the 5m open.
    const open =
      index > 0 && trade.side * (minute.open - trade.stop) < 0
        ? trade.stop
        : minute.open;
    const result = manage(
      tookOne ? { ...trade, bookedAt: bar.time } : trade,
      { ...minute, time: bar.time, open },
      late,
      atCut && index === minutes.length - 1,
      p,
    );
    tookOne ||= result.tookOne;
    if (result.exit) return { tookOne, exit: result.exit };
  }
  return { tookOne, exit: undefined };
}

function plan(
  c: Candidate,
  b: Point,
  tick: number,
  dayNet: number,
  p: FibV3Config,
  momentumOnly?: FibMomentumOnly,
) {
  const { side, tip } = c;
  const distance =
    c.kind === "momentum"
      ? side * (b.close - c.price)
      : side === 1
        ? b.close - Math.min(b.low, tip)
        : Math.max(b.high, tip) - b.close;
  const margin = Math.max(1, 0.1 * b.refAtr * b.volatility);
  const rawTicks = Math.ceil(
    Math.max(distance + margin, 0.45 * b.refAtr) / tick - 1e-7,
  );
  const rejectionCap =
    c.kind === "rejection" && p.enhanceFibRejection
      ? Math.min(p.fibRejectionStop, p.fibRejectionStopAtr * b.refAtr)
      : Infinity;
  const cap = Math.min(
    p.capAtr * b.refAtr,
    p.hardStop || Infinity,
    rejectionCap,
    c.family === "pdl" ? p.pdlStop : Infinity,
  );
  if (rawTicks < 1) return "Invalid stop distance";
  if (rawTicks > Math.floor(cap / tick + 1e-7))
    return "Stop exceeds the configured risk cap";
  const risk = rawTicks * tick;
  const round = (price: number) =>
    Number((Math.round(price / tick + 1e-9) * tick).toFixed(10));
  const initialStop = round(b.close - side * risk);
  const fullExitR =
    c.family === "ema"
      ? p.emaPullbackTargetR
      : momentumOnly === "FM-1.5R"
        ? 1.5
        : undefined;
  const singleTarget = fullExitR !== undefined;
  const t2 = round(b.close + side * (fullExitR ?? p.t2R) * risk);
  const t1 = singleTarget ? t2 : round(b.close + side * p.t1R * risk);
  if (
    side * (t1 - b.close) <= 0 ||
    (!singleTarget && side * (t2 - t1) <= 0) ||
    Math.min(initialStop, t2) <= 0
  )
    return "Invalid stop or target prices";
  const part = singleTarget ? 0 : p.book / 100;
  const reward =
    side * (part * (t1 - b.close) + (1 - part) * (t2 - b.close)) - p.cost;
  if (p.minReward > 0 && reward / (risk + p.cost) + 1e-8 < p.minReward)
    return "Net reward is below the minimum R/R";
  if (p.lossLimit > 0 && dayNet - risk - p.cost < -p.lossLimit - 1e-8)
    return "Trade would exceed the daily loss limit";
  return {
    initialStop,
    t1,
    t2,
    singleTarget: singleTarget ? (true as const) : undefined,
  };
}

function confirms(
  c: Candidate,
  b: Point,
  prev: Point,
  trend: Trend,
  tick: number,
  p: FibV3Config,
) {
  const { side: d, code, price } = c;
  if (!(d === 1 ? p.ce : p.pe)) return false;
  const trigger = d === 1 ? prev.high : prev.low;
  const progress = d * (b.close - trigger);
  if (
    (d === 1 ? b.low < prev.low : b.high > prev.high) ||
    progress < tick * 0.99 ||
    d * (b.close - b.open) <= 0 ||
    progress > 0.55 * prev.refAtr
  )
    return false;
  const wickBased =
    code !== "HL" &&
    code !== "LH" &&
    code !== "VWAP PB" &&
    !code.startsWith("FAIL ");
  const decisive = d === 1 ? prev.strongUp : prev.strongDown;
  if (
    wickBased &&
    !decisive &&
    (b.body < 0.45 || (d === 1 ? b.clv : 1 - b.clv) < 0.67)
  )
    return false;
  if (
    trend.lateral ||
    (trend.pm && !(d === 1 ? trend.up : trend.down)) ||
    (d === 1 ? trend.upVotes : trend.downVotes) < 2
  )
    return false;
  const hasVwap = Number.isFinite(b.vwap);
  if (p.vwap === "Required" && !hasVwap) return false;
  if (
    !(d === 1
      ? b.fast > b.slow && b.close > b.slow && b.rsi >= 52
      : b.fast < b.slow && b.close < b.slow && b.rsi <= 48)
  )
    return false;
  if (p.vwap !== "Off" && hasVwap && d * (b.close - b.vwap) < 0) return false;
  if (Math.abs(prev.close - price) > 0.8 * prev.refAtr) return false;
  const directional = (d * (prev.close - prev.open)) / prev.width;
  if (p.mode !== "Original" && directional < 0.25) return false;
  if (p.mode === "Selective") {
    const wickOK =
      d === 1
        ? prev.lower >= 0.25 || prev.engulfUp
        : prev.upper >= 0.25 || prev.engulfDown;
    const beyond = d * (b.close - price),
      stretch = d * (b.close - b.fast);
    if (
      directional < (wickBased ? 0.25 : 0.45) ||
      (wickBased && !wickOK) ||
      beyond <= 0 ||
      beyond > b.refAtr ||
      stretch <= 0 ||
      stretch > 0.8 * b.refAtr
    )
      return false;
  }
  return true;
}

function fibSetups(
  bar: Point,
  prev: Point,
  anchor: Range,
  tick: number,
  config: FibV3Config,
) {
  const span = anchor.high - anchor.low;
  const zone = Math.max(tick, Math.min(0.03 * span, 0.15 * bar.refAtr));
  const clearance = Math.max(tick, 0.08 * bar.refAtr);
  const levels = fibRatios.map((ratio) => ({
    ratio,
    price: anchor.low + span * ratio,
  }));
  const setups: Candidate[] = [];
  if (config.fibRejection) {
    for (const side of [1, -1] as const) {
      const tip = side === 1 ? bar.low : bar.high;
      const wick = side === 1 ? bar.lower : bar.upper;
      const location = side === 1 ? bar.clv : 1 - bar.clv;
      if (
        wick < (config.enhanceFibRejection ? config.fibRejectionWick : 0.35) ||
        location < 0.65
      )
        continue;
      const nearest = levels
        .filter(({ price, ratio }) => {
          const depth = side * (price - tip);
          const reclaimed = side * (bar.close - price);
          return (
            (!config.enhanceFibRejection || rejectionRatios.has(ratio)) &&
            depth >= -zone &&
            depth <= zone + 0.35 * bar.refAtr &&
            reclaimed >= clearance &&
            reclaimed <= 0.8 * bar.refAtr
          );
        })
        .sort((a, b) => Math.abs(a.price - tip) - Math.abs(b.price - tip))[0];
      if (nearest)
        setups.push({
          side,
          code: "FIB REJ " + nearest.ratio,
          price: nearest.price,
          tip,
          rank: 96,
          kind: "rejection",
        });
    }
  }

  const side = bar.close > bar.open ? 1 : -1;
  const location = side === 1 ? bar.clv : 1 - bar.clv;
  if (
    !config.fibMomentum ||
    bar.body < 0.55 ||
    location < 0.72 ||
    bar.width > 1.8 * bar.refAtr
  )
    return { setups };
  // Pick the last level crossed in the direction of the move.
  const broken = (side === 1 ? [...levels].reverse() : levels).find(
    ({ price }) =>
      side * (prev.close - price) <= 0 &&
      side * (bar.open - price) <= zone &&
      side * (bar.close - price) >= clearance,
  );
  if (!broken) return { setups };
  const extension = side * (bar.close - broken.price);
  if (extension > 1.1 * bar.refAtr) return { setups };
  const momentum: Candidate = {
    side,
    code: "FIB MOM " + broken.ratio,
    price: broken.price,
    tip: broken.price,
    rank: 94,
    kind: "momentum",
  };
  setups.push(momentum);
  const strongBreak =
    bar.body >= 0.75 && location >= 0.82 && extension <= 0.65 * bar.refAtr;
  return { setups, immediate: strongBreak ? momentum : undefined };
}

function fibConfirmationIssue(
  c: Candidate,
  b: Point,
  prev: Point,
  trend: Trend,
  tick: number,
  p: FibV3Config,
  immediate: boolean,
) {
  const { side, price, kind } = c;
  if (!(side === 1 ? p.ce : p.pe)) return "Side disabled";
  const beyond = side * (b.close - price);
  const location = side === 1 ? b.clv : 1 - b.clv;
  if (!immediate) {
    const trigger = side === 1 ? prev.high : prev.low;
    const adverse = side === 1 ? b.low : b.high;
    const progress = side * (b.close - trigger);
    if (kind === "rejection" && side * (adverse - c.tip) < 0)
      return "Confirmation broke the rejection wick";
    if (kind === "retest" && side * (adverse - c.tip) < 0)
      return "Confirmation broke the retest wick";
    if (kind === "momentum" && side * (adverse - price) < tick * 0.99)
      return momentumRetest;
    const minBody = Math.max(
      p.mode === "Selective" ? 0.55 : 0.42,
      kind === "rejection" && p.enhanceFibRejection
        ? p.fibRejectionConfirmBody
        : 0,
    );
    if (
      progress < tick * 0.99 ||
      side * (b.close - b.open) <= 0 ||
      b.body < minBody ||
      location < 0.67
    )
      return "Next candle did not confirm";
    if (progress > 0.85 * b.refAtr || beyond > 1.1 * b.refAtr)
      return "Confirmation extended too far from the setup";
  }
  const hasVwap = Number.isFinite(b.vwap);
  if (p.vwap === "Required" && !hasVwap) return "Required VWAP unavailable";
  if (p.vwap !== "Off" && hasVwap && side * (b.close - b.vwap) < 0)
    return "Close is on the wrong side of VWAP";

  if (kind === "rejection") {
    if (p.mode === "Selective" && side * (b.close - b.fast) < 0)
      return "Rejection has yet to recover EMA 9";
  } else if (
    trend.lateral ||
    (trend.pm && !(side === 1 ? trend.up : trend.down)) ||
    (side === 1 ? trend.upVotes : trend.downVotes) < 2 ||
    !(side === 1
      ? b.fast > b.slow && b.close > b.slow && b.rsi >= 52
      : b.fast < b.slow && b.close < b.slow && b.rsi <= 48)
  ) {
    return "Momentum trend did not confirm";
  }
}

function retestFrom(
  c: Candidate,
  b: Point,
  tick: number,
): Candidate | undefined {
  const { side, price } = c;
  const tip = side === 1 ? b.low : b.high;
  const penetration = side * (price - tip);
  const clearance = Math.max(tick, 0.05 * b.refAtr);
  if (penetration > 0.35 * b.refAtr || side * (b.close - price) < clearance)
    return;
  return {
    side,
    price,
    tip,
    code: c.code.replace("FIB MOM ", "FIB RET "),
    kind: "retest",
    rank: 98,
  };
}

function pivot(points: Point[], side: Side) {
  const bars = points.slice(-5);
  const value = (bar: Point) => (side === 1 ? bar.high : -bar.low);
  const center = bars[2]!;
  return value(center) >= Math.max(value(bars[0]!), value(bars[1]!)) &&
    value(center) > Math.max(value(bars[3]!), value(bars[4]!))
    ? center
    : undefined;
}

function rangeFor(bar: Candle): Range {
  return { ...bar, through: bar.time };
}
function extendRange(range: Range, bar: Candle, closeTime: number) {
  if (range.through !== bar.time) return;
  range.high = Math.max(range.high, bar.high);
  range.low = Math.min(range.low, bar.low);
  range.close = bar.close;
  range.through = closeTime;
}

export function runFibV3(
  bars: readonly Candle[],
  step: number,
  tick: number,
  config = defaultFibV3,
  momentumOnly?: FibMomentumOnly,
  executionMinutes?: FibV3ExecutionMinutes,
) {
  // Isolate before candidate generation so other setups cannot occupy a
  // position, consume daily limits, veto a signal or trigger a cooldown.
  const p = momentumOnly
    ? {
        ...config,
        fibMomentum: true,
        fibRejection: false,
        enableFibRetestFix: false,
      }
    : config.combo2Ema20
      ? {
          ...combo2FibV3,
          cost: config.cost,
          history: config.history,
          showEMA: config.showEMA,
        }
      : config.pineClean
        ? { ...config, ...pineCleanRules }
        : config;
  const sessions = fibV3Sessions(p);
  const combo = !!p.combo2Ema20 && !momentumOnly;
  if (combo && step !== 300) throw Error("Select 5m candles for Combo 2.");
  const comboEntries = new Set<boolean>();
  let ema20 = NaN,
    warm = 0,
    sessionBars = 0;
  if (
    !Number.isInteger(step) ||
    step < 60 ||
    step % 60 ||
    (sessions.orEnd - sessions.orStart) % step
  )
    throw Error(
      "Use regular minute candles aligned with the opening range. Try 5m.",
    );
  if (!Number.isFinite(tick) || tick <= 0)
    throw Error("Chart tick size is unavailable.");

  const indicators = makeIndicators();
  const points: Point[] = [];
  const trades: FibV3Trade[] = [];
  const ema: { time: number; fast: number; slow: number }[] = [];
  const breaks = new Map<number, Break>();
  const levelSkips = new Map<number, LevelSkips>();
  let events: FibV3Event[] = [];
  const skipped: FibV3Skipped[] = [];
  let day = NaN,
    lastClose = NaN,
    lastBar = NaN,
    runBars = 0,
    outside = false;
  let opening: Range | undefined,
    current: Range | undefined,
    prior: Range | undefined;
  let volume = 0,
    pv = 0,
    volumeOK = false;
  let swingHigh = NaN,
    swingLow = NaN,
    hl: Swing | undefined,
    lh: Swing | undefined;
  let arm: { side: Side; index: number } | undefined;
  let queue: { pm: boolean; candidates: Candidate[] } | undefined;
  let entries = 0,
    losses = 0,
    dayNet = 0,
    lastExit = -Infinity;
  let active: FibV3Trade | undefined;
  let closed = 0,
    wins = 0,
    net = 0,
    gain = 0,
    lossSum = 0,
    peak = 0,
    drawdown = 0;
  let openingSessions = 0;
  let comboMinuteFallbacks = 0;
  let retestHandoffs = 0,
    levelCooldowns = 0;

  for (const [i, candle] of bars.entries()) {
    const start = dayOpen(candle.time) - 9.25 * 3600;
    const newDay = start !== day,
      aligned = candle.time === lastClose;
    const time = candle.time - start;
    const closeTime = Math.min(
      candle.time + step,
      dayOpen(candle.time) + 22500,
    );
    const endTime = closeTime - start;
    const event = (message: string) =>
      events.push({ time: closeTime, message });
    events = [];
    const prev = points.at(-1),
      twoAgo = points.at(-2),
      oldSlow = points.at(-3)?.slow ?? NaN;
    if (combo) {
      const elapsed = candle.time - dayOpen(candle.time);
      if (newDay && sessionBars === 75) warm++;
      if (newDay) sessionBars = 0;
      if (elapsed === sessionBars * step) sessionBars++;
      // Only the third consecutive 5m close completes a 15m bucket.
      if (
        elapsed >= 0 &&
        elapsed < 22500 &&
        elapsed % 900 === 600 &&
        prev?.time === candle.time - step &&
        twoAgo?.time === candle.time - 2 * step
      )
        ema20 = Number.isFinite(ema20)
          ? ema20 + (2 / 21) * (candle.close - ema20)
          : candle.close;
    }
    if (newDay) {
      comboEntries.clear();
      skipped.length = 0;
      levelSkips.clear();
      prior = current?.through === day + sessions.end ? current : undefined;
      day = start;
      opening = current = undefined;
      volume = pv = entries = losses = dayNet = 0;
      outside = volumeOK = false;
      arm = undefined;
      lastExit = -Infinity;
    }
    if (newDay || !aligned) {
      runBars = 0;
      swingHigh = swingLow = NaN;
      hl = lh = undefined;
      breaks.clear();
      if (!newDay && time > sessions.orEnd) outside = true;
    }
    if (time >= sessions.orStart && time < sessions.end) {
      if (time === sessions.orStart) volumeOK = true;
      else if (!aligned) volumeOK = false;
      if (candle.volume !== undefined && candle.volume > 0) {
        volume += candle.volume;
        pv += ((candle.high + candle.low + candle.close) / 3) * candle.volume;
      } else volumeOK = false;
    }
    if (time === sessions.orStart && endTime <= sessions.orEnd)
      opening = rangeFor(candle);
    if (opening && endTime <= sessions.orEnd) {
      extendRange(opening, candle, closeTime);
      if (
        endTime === sessions.orEnd &&
        opening.through === closeTime &&
        opening.high > opening.low
      )
        openingSessions++;
    }
    if (time >= sessions.orStart && endTime <= sessions.end) {
      runBars++;
      if (time === sessions.orStart) current = rangeFor(candle);
      if (current) extendRange(current, candle, closeTime);
    }

    const { open, high, low, close } = candle;
    const width = Math.max(high - low, tick);
    const body = Math.abs(close - open) / width;
    const lower = (Math.min(open, close) - low) / width,
      upper = (high - Math.max(open, close)) / width;
    const clv = (close - low) / width;
    const engulfUp =
      !!prev &&
      aligned &&
      !newDay &&
      low <= prev.low &&
      close > prev.high &&
      close > open &&
      body >= 0.45;
    const engulfDown =
      !!prev &&
      aligned &&
      !newDay &&
      high >= prev.high &&
      close < prev.low &&
      close < open &&
      body >= 0.45;
    const wick: Side | 0 =
      close > open && lower >= 0.25 && clv >= 0.65
        ? 1
        : close < open && upper >= 0.25 && (high - close) / width >= 0.65
          ? -1
          : 0;
    const probe: Side | 0 =
      clv > 0.5 && (lower >= 0.15 || engulfUp)
        ? 1
        : clv < 0.5 && (upper >= 0.15 || engulfDown)
          ? -1
          : 0;
    const wickTip = wick === 1 ? low : high;
    const vwap =
      volumeOK && volume > 0 && time < sessions.end ? pv / volume : NaN;
    const b: Point = {
      ...candle,
      ...indicators(candle),
      width,
      body,
      lower,
      upper,
      clv,
      engulfUp,
      engulfDown,
      strongUp: clv >= 0.67 && (lower >= 0.32 || engulfUp),
      strongDown: 1 - clv >= 0.67 && (upper >= 0.32 || engulfDown),
      vwap,
    };
    points.push(b);
    if (p.showEMA) ema.push({ time: b.time, fast: b.fast, slow: b.slow });
    if (points.length > 11) points.shift();
    lastClose = closeTime;
    lastBar = candle.time;

    let exited = false;
    if (active) {
      const intrabars = combo ? alignedMinutes(b, executionMinutes) : undefined;
      if (combo && !intrabars) comboMinuteFallbacks++;
      const late = newDay || time >= sessions.cut;
      const atCut = endTime >= sessions.cut;
      const { tookOne, exit } = intrabars
        ? manageCombo2(active, b, late, atCut, p, intrabars)
        : manage(active, b, late, atCut, p);
      const messages: string[] = [];
      if (tookOne) {
        active.bookedAt = candle.time;
        messages.push("T1 " + active.t1);
      }
      if (exit) {
        active.exit = exit;
        closed++;
        wins += Number(exit.points > 0);
        gain += Math.max(exit.points, 0);
        lossSum += Math.max(-exit.points, 0);
        net += exit.points;
        peak = Math.max(peak, net);
        drawdown = Math.max(drawdown, peak - net);
        if (!newDay) {
          dayNet += exit.points;
          losses += Number(exit.points < 0);
          lastExit = i;
        }
        messages.push(
          "EXIT " +
            exit.reason +
            " @ " +
            exit.price +
            " | net " +
            exit.points +
            " pts" +
            (exit.conflict ? " | stop first" : ""),
        );
        arm = undefined;
        exited = true;
      } else if (
        active.bookedAt !== undefined &&
        active.stop !== active.entry &&
        active.side * (close - active.entry) >= tick * (combo ? 1 - 1e-8 : 0.99)
      ) {
        active.stop = active.entry;
        active.stopMovedAt = candle.time;
        messages.push("SL " + active.stop + " from next bar");
      }
      if (messages.length) event(active.setup + " | " + messages.join(" | "));
      if (exit) active = undefined;
    }

    const previousQueue = queue;
    queue = undefined;
    const ready =
      opening &&
      opening.through === start + sessions.orEnd &&
      opening.high > opening.low;
    const afterOpening =
      ready && time >= sessions.orEnd && endTime <= sessions.cut;
    const scan = afterOpening && aligned && b.refAtr > 0 && !!prev;
    const am =
      (p.pineClean ? time : endTime) >= sessions.amStart &&
      endTime <= sessions.amEnd &&
      endTime < sessions.cut;
    const pm =
      p.pm &&
      time >= sessions.pmStart &&
      endTime <= sessions.pmEnd &&
      endTime < sessions.cut;
    const entersPm = pm && (!aligned || time - step < sessions.pmStart);
    const timed = am || pm;
    const windowEnd = pm ? sessions.pmEnd : sessions.amEnd;
    const afternoonSlot = endTime >= combo2Rules.afternoonStart;
    const canArm =
      scan &&
      (!combo ||
        (warm >= combo2Rules.warmupSessions &&
          !comboEntries.has(afternoonSlot))) &&
      (endTime <= sessions.amEnd || pm) &&
      endTime < sessions.cut &&
      !active &&
      !exited &&
      i - lastExit > p.cooldown &&
      entries < p.maxTrades &&
      losses < p.maxLosses &&
      (!p.lossLimit || dayNet > -p.lossLimit);

    const orHigh = opening?.high ?? NaN,
      orLow = opening?.low ?? NaN;
    const span = orHigh - orLow,
      mid = (orHigh + orLow) / 2;
    const zone = Math.max(tick * 0.5, span * 0.03);
    const pad = Math.max(tick, (b.refAtr || 0) * 0.1);
    const tol = Math.max(tick, (b.refAtr || 0) * 0.12);
    const wasInside = !outside;
    if (
      !canArm ||
      entersPm ||
      (arm && (i - arm.index > 10 || arm.side * (close - mid) < -zone))
    )
      arm = undefined;
    if (afterOpening && (close > orHigh || close < orLow)) outside = true;
    if (
      !momentumOnly &&
      canArm &&
      endTime < windowEnd &&
      !arm &&
      body >= 0.45
    ) {
      if (close >= orHigh + pad && prev.close < orHigh + pad && close > open)
        arm = { side: 1, index: i };
      if (close <= orLow - pad && prev.close > orLow - pad && close < open)
        arm = { side: -1, index: i };
    }

    const candidates: Candidate[] = [];
    let immediate: Candidate | undefined;
    const anchor = p.fibAnchor === "Previous day" ? prior : opening;
    if (canArm && timed && anchor && anchor.high > anchor.low) {
      const fib = fibSetups(b, prev, anchor, tick, p);
      candidates.push(...fib.setups);
      immediate = fib.immediate;
    }
    const add = (
      side: Side,
      code: string,
      price: number,
      tip: number,
      rank: number,
      family?: Candidate["family"],
    ) => candidates.push({ side, code, price, tip, rank, family });
    const emaOutside = (side: Side) =>
      side * (close - (side === 1 ? orHigh : orLow)) >= tick * 0.99 &&
      side * (b.fast - b.slow) >= p.emaPullbackSeparationAtr * b.refAtr;
    const touch = (side: Side, level: number, oldLevel: number, w: number) => {
      const depth = side * (level - wickTip);
      return (
        side * ((prev?.close ?? NaN) - oldLevel) >= -w &&
        depth >= -w &&
        depth <= w + 0.2 * b.refAtr &&
        side * (close - level) > w
      );
    };
    const key = (price: number, name: string, w: number) => {
      if (!probe) return;
      const tip = probe === 1 ? low : high,
        depth = probe * (price - tip);
      const proximity = Math.max(w, tol);
      if (
        depth >= -proximity &&
        depth <= proximity + 0.4 * b.refAtr &&
        probe * (close - price) >= tick * 0.99
      )
        add(probe, "KEY " + name, price, tip, 28);
    };
    const fUp = orLow + 0.618 * span,
      fDown = orHigh - 0.618 * span;
    if (canArm && timed && arm && i > arm.index && wick === arm.side) {
      const edge = wick === 1 ? orHigh : orLow,
        fib = wick === 1 ? fUp : fDown;
      const hitEdge = touch(wick, edge, edge, zone),
        hitMid = touch(wick, mid, mid, zone);
      const hitFib = touch(wick, fib, fib, zone);
      if (hitEdge || hitMid || hitFib) {
        const useMid =
          hitMid &&
          (!hitFib || Math.abs(wickTip - mid) < Math.abs(wickTip - fib));
        const useEdge = hitEdge && !hitMid && !hitFib;
        add(
          wick,
          useEdge ? "RET 1.0" : useMid ? "PB 0.500" : "PB 0.618",
          useEdge ? edge : useMid ? mid : fib,
          wickTip,
          100,
        );
      }
    }
    if (!momentumOnly && scan) {
      const levels = [
        orHigh,
        orLow,
        mid,
        fUp,
        fDown,
        orHigh + 0.618 * span,
        orLow - 0.618 * span,
        opening?.open,
        opening?.close,
        prior?.high,
        prior?.low,
        prior?.close,
        swingHigh,
        swingLow,
        p.levelA || undefined,
        p.levelB || undefined,
      ];
      for (const [j, level] of levels.entries()) {
        if (level === undefined || !Number.isFinite(level)) {
          breaks.delete(j);
          continue;
        }
        const w = j <= 6 ? zone : tol,
          name = levelNames[j]!;
        if (name === "PDL" && p.pdlSetups === "Off") continue;
        const enhancedPdl = name === "PDL" && p.pdlSetups === "Enhanced";
        if (!enhancedPdl) key(level, name, w);
        if (!enhancedPdl && wick && touch(wick, level, level, w)) {
          if (j >= 2 && j <= 4 && wasInside) {
            if (close <= orHigh && close >= orLow)
              add(wick, "PRE " + name, level, wickTip, 75);
          } else
            add(
              wick,
              "REJ " + name,
              level,
              wickTip,
              j >= 2 && j <= 6 ? 31 : 30,
            );
        }
        if (j > 1 && j < 9) continue;
        const clearance = Math.max(pad, w);
        if (
          wick &&
          wick * (level - wickTip) >= clearance &&
          wick * (prev.close - level) >= 0 &&
          wick * (open - level) >= 0 &&
          wick * (close - level) > w
        )
          add(
            wick,
            enhancedPdl ? "PDL SWEEP" : "SWEEP " + name,
            level,
            wickTip,
            85,
            enhancedPdl ? "pdl" : undefined,
          );
        const broken = breaks.get(j);
        if (broken && broken.price === level) {
          const { side } = broken,
            age = i - broken.index;
          broken.far =
            side === 1 ? Math.max(broken.far, high) : Math.min(broken.far, low);
          const lost = side * (close - level) < -w,
            held =
              wick === side &&
              touch(side, level, level, w) &&
              (!enhancedPdl || side * (level - wickTip) >= -tick * 0.99);
          if (
            !enhancedPdl &&
            lost &&
            age >= 1 &&
            age <= 3 &&
            side * (close - open) < 0
          )
            add(opposite(side), "FAIL " + name, level, broken.far, 95);
          if (held && age >= 1 && age <= 12)
            add(
              side,
              enhancedPdl ? "PDL RETEST" : "FLIP " + name,
              level,
              wickTip,
              90,
              enhancedPdl ? "pdl" : undefined,
            );
          if (lost || held || age >= 12) breaks.delete(j);
        } else breaks.delete(j);
        const upCross =
          prev.close <= level && close > level + clearance && close > open;
        const downCross =
          prev.close >= level && close < level - clearance && close < open;
        if ((upCross || downCross) && body >= 0.45)
          breaks.set(j, {
            price: level,
            side: upCross ? 1 : -1,
            index: i,
            far: upCross ? high : low,
          });
      }
      if (p.vwap !== "Off" && Number.isFinite(vwap)) {
        key(vwap, "VWAP", tol);
        if (wick && touch(wick, vwap, prev.vwap, tol))
          add(wick, "VWAP REJ", vwap, wickTip, 65);
        if (twoAgo && prev.time >= start + sessions.orEnd && body >= 0.45) {
          const upTest =
            twoAgo.close > twoAgo.vwap + tol &&
            prev.low <= prev.vwap + tol &&
            prev.low >= prev.vwap - tol - pad &&
            prev.close >= prev.vwap - tol;
          const downTest =
            twoAgo.close < twoAgo.vwap - tol &&
            prev.high >= prev.vwap - tol &&
            prev.high <= prev.vwap + tol + pad &&
            prev.close <= prev.vwap + tol;
          if (upTest && close > prev.high && close > open && close > vwap + tol)
            add(1, "VWAP PB", vwap, Math.min(prev.low, low), 70);
          if (
            downTest &&
            close < prev.low &&
            close < open &&
            close < vwap - tol
          )
            add(-1, "VWAP PB", vwap, Math.max(prev.high, high), 70);
        }
      }
      const enhancedEma = p.emaPullbacks === "Enhanced";
      if (
        pm &&
        wick &&
        p.emaPullbacks !== "Off" &&
        (!enhancedEma ||
          (endTime + step <= sessions.emaCut && emaOutside(wick)))
      ) {
        const family = enhancedEma ? "ema" : undefined;
        if (touch(wick, b.slow, prev.slow, tol))
          add(wick, "EMA21 PB", b.slow, wickTip, 59, family);
        else if (touch(wick, b.fast, prev.fast, tol))
          add(wick, "EMA9 PB", b.fast, wickTip, 58, family);
      }
    }
    if (
      !momentumOnly &&
      time >= sessions.orStart &&
      endTime <= sessions.cut &&
      runBars >= 5
    ) {
      const pivotLow = pivot(points, -1),
        pivotHigh = pivot(points, 1);
      if (pivotLow) {
        hl =
          pivotLow.low > swingLow
            ? { trigger: pivotLow.high, index: i }
            : undefined;
        swingLow = pivotLow.low;
      }
      if (pivotHigh) {
        lh =
          pivotHigh.high < swingHigh
            ? { trigger: pivotHigh.low, index: i }
            : undefined;
        swingHigh = pivotHigh.high;
      }
      if (hl) {
        if (low < swingLow || i - hl.index > 4) hl = undefined;
        else if (close > hl.trigger && close > open) {
          if (scan) add(1, "HL", hl.trigger, swingLow, 80);
          hl = undefined;
        }
      }
      if (lh) {
        if (high > swingHigh || i - lh.index > 4) lh = undefined;
        else if (close < lh.trigger && close < open) {
          if (scan) add(-1, "LH", lh.trigger, swingHigh, 80);
          lh = undefined;
        }
      }
    }

    const queued =
      !newDay && previousQueue?.pm === pm ? previousQueue.candidates : [];
    if (canArm && timed && (queued.length || immediate)) {
      const recent = points.slice(-Math.min(11, runBars));
      const travel = recent.reduce(
        (sum, point, j) =>
          j ? sum + Math.abs(point.close - recent[j - 1]!.close) : sum,
        0,
      );
      const er =
        recent.length >= 5
          ? travel > 0
            ? Math.abs(close - recent[0]!.close) / travel
            : 0
          : NaN;
      const squeezed = Math.abs(b.fast - b.slow) <= 0.15 * b.refAtr;
      const upSlope = b.slow > oldSlow && close > b.slow;
      const downSlope = b.slow < oldSlow && close < b.slow;
      const trend = {
        pm,
        up: b.fast > b.slow && upSlope,
        down: b.fast < b.slow && downSlope,
        lateral:
          er < 0.25 &&
          (squeezed || !Number.isFinite(b.adx) || b.adx < 18 || er < 0.125),
        upVotes:
          Number(b.fast > b.slow && !squeezed) +
          Number(upSlope) +
          Number(b.adx >= 18 && b.diUp > b.diDown),
        downVotes:
          Number(b.fast < b.slow && !squeezed) +
          Number(downSlope) +
          Number(b.adx >= 18 && b.diDown > b.diUp),
      };
      const ready = immediate ? [...queued, immediate] : queued;
      const levelId = (c: Candidate) => Math.round(c.price / tick);
      const cooling = (c: Candidate) =>
        p.sameLevelCooldown &&
        closeTime < (levelSkips.get(levelId(c))?.until ?? 0);
      const record = (c: Candidate, reason: string, count = true) => {
        if (c.kind || c.family || reason === "Same-level cooldown") {
          skipped.push({
            time: b.time,
            setup: cePe(c.side) + " " + c.code,
            reason,
          });
          if (skipped.length > 12) skipped.shift();
        }
        if (
          !p.sameLevelCooldown ||
          !c.kind ||
          !count ||
          reason === "Side disabled"
        )
          return;
        const id = levelId(c);
        const history = levelSkips.get(id) ?? {};
        const oppositeSkip = c.side === 1 ? history.pe : history.ce;
        if (
          oppositeSkip !== undefined &&
          closeTime - oppositeSkip <= p.levelChopMinutes * 60
        ) {
          levelSkips.set(id, {
            until: closeTime + p.levelCooldownMinutes * 60,
          });
          levelCooldowns++;
        } else {
          if (c.side === 1) history.ce = closeTime;
          else history.pe = closeTime;
          levelSkips.set(id, history);
        }
      };
      const eligible = ready
        .flatMap((c) => {
          if (combo && !(c.side * (close - ema20) > 0)) return [];
          if (cooling(c)) {
            record(c, "Same-level cooldown", false);
            return [];
          }
          if (
            c.family === "ema" &&
            (endTime > sessions.emaCut || !emaOutside(c.side))
          ) {
            record(c, "EMA pullback outside-range trend or cutoff failed");
            return [];
          }
          if (c.kind) {
            const issue = fibConfirmationIssue(
              c,
              b,
              prev,
              trend,
              tick,
              p,
              c === immediate,
            );
            if (issue) {
              record(c, issue);
              if (
                p.enableFibRetestFix &&
                c.kind === "momentum" &&
                issue === momentumRetest &&
                !cooling(c) &&
                endTime + step <= windowEnd &&
                endTime + step < sessions.cut
              ) {
                const handoff = retestFrom(c, b, tick);
                if (handoff) {
                  candidates.push(handoff);
                  retestHandoffs++;
                }
              }
              return [];
            }
          } else if (!confirms(c, b, prev, trend, tick, p)) return [];
          if (
            momentumOnly === "FM-Trend" &&
            (!opening || c.side * (close - opening.open) <= 0)
          ) {
            record(c, "Momentum close did not align with the day open");
            return [];
          }
          const levels = plan(c, b, tick, dayNet, p, momentumOnly);
          if (typeof levels === "string") {
            record(c, levels);
            return [];
          }
          const distance = Math.abs(
            c.kind
              ? close - c.price
              : (c.side === 1 ? prev.low : prev.high) - c.price,
          );
          return [{ c, levels, distance }];
        })
        .filter(({ c }) => {
          if (!cooling(c)) return true;
          record(c, "Same-level cooldown", false);
          return false;
        });
      eligible.sort((a, b) => b.c.rank - a.c.rank || a.distance - b.distance);
      const best = eligible[0];
      if (best && eligible.every(({ c }) => c.side === best.c.side)) {
        const { c, levels } = best;
        const setup = cePe(c.side) + " " + (pm ? "PM " : "") + c.code;
        active = {
          side: c.side,
          kind: c.kind,
          setup,
          level: c.price,
          time: b.time,
          confirmed: closeTime,
          entry: close,
          stop: levels.initialStop,
          ...levels,
          labelPrice:
            Math.round(
              (levels.initialStop -
                c.side * Math.max(3 * tick, 0.18 * b.refAtr)) /
                tick,
            ) * tick,
        };
        entries++;
        if (combo) comboEntries.add(afternoonSlot);
        trades.push(active);
        arm = undefined;
        event(
          setup +
            " | ENTRY " +
            close +
            " | SL " +
            active.stop +
            (active.singleTarget
              ? " | TARGET " + active.t2
              : " | T1 " + active.t1 + " | T2 " + active.t2),
        );
      }
    }
    if (
      canArm &&
      !active &&
      timed &&
      candidates.length &&
      endTime + step <= windowEnd &&
      endTime + step < sessions.cut
    ) {
      const setups = combo
        ? candidates.filter((c) => combo2Setup(c, b, tick))
        : candidates;
      if (setups.length) queue = { pm, candidates: setups };
    }
  }

  return {
    trades,
    ema,
    events,
    skipped,
    previousDayReady: !!prior,
    lastBar,
    lastClose,
    openingSessions,
    comboWarmup: combo
      ? Math.max(0, combo2Rules.warmupSessions - warm)
      : undefined,
    comboMinuteFallbacks: combo ? comboMinuteFallbacks : undefined,
    retestHandoffs,
    levelCooldowns,
    metrics: {
      closed,
      net,
      winPercent: closed ? (100 * wins) / closed : undefined,
      profitFactor: lossSum > 0 ? gain / lossSum : undefined,
      drawdown,
    },
  };
}
