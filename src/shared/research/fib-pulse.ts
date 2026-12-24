import { dayOpen, type Candle } from "../chart-strategies";
import { defaultFibPulse, type FibPulseConfig } from "./fib-v3-config";
import type { FibV3Event, FibV3Trade } from "./fib-v3";
import { smooth } from "./indicators";
import type { Side } from "./model";

// Session cutoffs use the candle's opening minute in IST.
const sessionOpen = 9 * 60 + 15;
const driveEnd = 9 * 60 + 45;
const entryEnd = 15 * 60;

export type PendingPulse = {
  side: Side;
  tag: "OPEN" | "FIB" | "EMA" | "REV";
  stop: number;
  level: number;
};
export type Morning = {
  from: number;
  to: number;
  high: number;
  low: number;
  fib236: number;
};
export type PulseEmaPoint = { time: number; fast: number; slow: number };
export type V42Signal = {
  time: number;
  confirmed: number;
  side: Side;
  tag: "FIB" | "EMA";
  stop: number;
  level: number;
  labelPrice: number;
};

const direction = (side: Side) => (side === 1 ? "CE" : "PE");

export function updatePulseTrade(
  trade: FibV3Trade,
  b: Candle,
  newDay: boolean,
  minute: number,
  cost: number,
) {
  const { side, entry, stop, t1, t2 } = trade;
  const stopped = side === 1 ? b.low <= stop : b.high >= stop;
  const first = side === 1 ? b.high >= t1 : b.low <= t1;
  const second = side === 1 ? b.high >= t2 : b.low <= t2;
  let price: number;
  let reason: NonNullable<FibV3Trade["exit"]>["reason"];
  // The Pine study checks the old stop before targets, and time before a first T1 touch.
  if (newDay) {
    price = b.open;
    reason = "Late exit";
  } else if (stopped) {
    price = side === 1 ? Math.min(b.open, stop) : Math.max(b.open, stop);
    reason = trade.bookedAt === undefined ? "SL" : "Cost SL";
  } else if (second) {
    trade.bookedAt ??= b.time;
    price = t2;
    reason = "T2";
  } else if (minute >= entryEnd + 10) {
    price = b.close;
    reason = "Time";
  } else {
    if (first && trade.bookedAt === undefined) {
      trade.bookedAt = trade.stopMovedAt = b.time;
      trade.stop = entry;
    }
    return;
  }
  const points =
    side *
      (trade.bookedAt === undefined
        ? price - entry
        : 0.5 * (t1 - entry) + 0.5 * (price - entry)) -
    cost;
  trade.exit = {
    time: b.time,
    labelPrice: side === 1 ? b.high : b.low,
    price,
    reason,
    points,
    conflict:
      !newDay && stopped && (second || (first && trade.bookedAt === undefined)),
  };
}

// Offline experiments are separate from the saved broker profile and IPC.
export type FibPulseReplayOptions = {
  setups?: "all" | "noFibCe" | "openEmaPe";
  maxStop?: number;
  ema20On15m?: boolean;
};

export function createPulseTracker(
  bars: readonly Candle[],
  step: number,
  tick: number,
  mEndTime: number,
  ema20On15m = false,
) {
  const end = Math.floor(mEndTime / 100) * 60 + (mEndTime % 100);
  const smoothTR = smooth(14, 1 / 14);
  const gain = smooth(14, 1 / 14);
  const loss = smooth(14, 1 / 14);
  const ema: PulseEmaPoint[] = [];
  const levels: Morning[] = [];
  let day = NaN;
  let continuous = false;
  let high = -Infinity;
  let low = Infinity;
  let driveSum = 0;
  let driveBars = 0;
  let ema20 = NaN;
  let upCross = -Infinity;
  let downCross = -Infinity;
  const width = (b: Candle) => Math.max(b.high - b.low, tick);
  const body = (b: Candle) => Math.abs(b.close - b.open) / width(b);

  const stepBar = (i: number, b: Candle) => {
    const prev = bars[i - 1];
    const { time, open, close } = b;
    const start = dayOpen(time);
    const newDay = day !== start;
    const minute = sessionOpen + (time - start) / 60;
    if (newDay) {
      day = start;
      high = -Infinity;
      low = Infinity;
      driveSum = driveBars = 0;
    }
    const gap = newDay || !prev || time - prev.time !== step;
    if (gap) continuous = false;
    if (time === start) continuous = true;

    if (
      ema20On15m &&
      (time - start) % 900 === 600 &&
      prev?.time === time - step &&
      bars[i - 2]?.time === time - 2 * step
    ) {
      ema20 = Number.isFinite(ema20)
        ? ema20 + (2 / 21) * (close - ema20)
        : close;
    }
    const last = ema.at(-1);
    const fast = last ? 0.2 * close + 0.8 * last.fast : close;
    const slow = last ? (close + 10 * last.slow) / 11 : close;
    ema.push({ time, fast, slow });
    if (last && fast > slow && last.fast <= last.slow) upCross = i;
    if (last && fast < slow && last.fast >= last.slow) downCross = i;

    const tr =
      Math.max(b.high, prev?.close ?? open) -
      Math.min(b.low, prev?.close ?? open);
    const atr = smoothTR(tr);
    const delta = close - (prev?.close ?? NaN);
    const up = gain(Math.max(0, delta));
    const down = loss(Math.max(0, -delta));
    const rsi = down === 0 ? 100 : 100 - 100 / (1 + up / down);

    const priorHigh = high;
    const priorLow = low;
    if (minute < driveEnd && minute === sessionOpen + driveBars * 5) {
      driveSum += driveBars === 0 ? b.high - b.low : tr;
      driveBars++;
    }
    const driveATR = driveSum / driveBars;
    if (minute >= sessionOpen && minute < end) {
      high = Math.max(high, b.high);
      low = Math.min(low, b.low);
    } else if (minute >= end && high >= low) {
      const current = levels.at(-1);
      if (current && current.from >= start) current.to = time;
      else
        levels.push({
          from: time,
          to: time,
          high,
          low,
          fib236: low + 0.236 * (high - low),
        });
    }

    return {
      b,
      prev,
      start,
      newDay,
      gap,
      minute,
      continuous,
      last,
      fast,
      slow,
      atr,
      rsi,
      ema20,
      upCross,
      downCross,
      high,
      low,
      priorHigh,
      priorLow,
      driveATR,
      driveBars,
      end,
    };
  };

  return { ema, levels, width, body, stepBar };
}

export function evalV42Setup(
  i: number,
  bars: readonly Candle[],
  ema: readonly PulseEmaPoint[],
  state: ReturnType<ReturnType<typeof createPulseTracker>["stepBar"]>,
  bodyRatio: number,
  p: Pick<
    FibPulseConfig,
    "useEma" | "useFib" | "minBodyPct" | "maxExtATR" | "maxATR"
  >,
  fibDone: ReadonlySet<Side>,
): { side: Side; tag: "FIB" | "EMA"; stop: number; level: number } | undefined {
  const { b, prev, minute, end, fast, slow, atr, rsi, upCross, downCross, high, low } =
    state;
  if (!prev || minute < end || minute >= entryEnd || !(atr > 0) || !Number.isFinite(rsi))
    return undefined;
  if (bodyRatio < p.minBodyPct) return undefined;

  const { close, open } = b;
  const notOverExtPe = slow - close <= p.maxExtATR * atr && rsi >= 32;
  const notOverExtCe = close - slow <= p.maxExtATR * atr && rsi <= 68;
  const emaSpreadOk = Math.abs(fast - slow) >= 0.12 * atr;
  const from = Math.max(0, i - 2);
  const recent = bars.slice(from, i + 1);
  const touchUp = recent.some((bar, j) => bar.low - ema[from + j]!.fast <= 0);
  const touchDn = recent.some((bar, j) => bar.high - ema[from + j]!.fast >= 0);

  const emaCe =
    p.useEma &&
    fast > slow &&
    emaSpreadOk &&
    close > fast &&
    close > open &&
    close > prev.high &&
    notOverExtCe &&
    (touchUp || i - upCross <= 6);
  const emaPe =
    p.useEma &&
    fast < slow &&
    emaSpreadOk &&
    close < fast &&
    close < open &&
    close < prev.low &&
    notOverExtPe &&
    (touchDn || i - downCross <= 6);
  const hasRange = high >= low;
  const fibPe =
    p.useFib &&
    !fibDone.has(-1) &&
    hasRange &&
    close < low &&
    close < open &&
    prev.close >= low &&
    fast < slow &&
    notOverExtPe;
  const fibCe =
    p.useFib &&
    !fibDone.has(1) &&
    hasRange &&
    close > high &&
    close > open &&
    prev.close <= high &&
    fast > slow &&
    notOverExtCe;

  const ceSetup = fibCe || emaCe;
  const peSetup = fibPe || emaPe;
  if (!ceSetup && !peSetup) return undefined;

  const isFib = fibCe || fibPe;
  const side: Side = ceSetup ? 1 : -1;
  const slBuf = 0.2 * atr;
  const rawStop = isFib
    ? side === 1
      ? Math.min(b.low, high) - slBuf
      : Math.max(b.high, low) + slBuf
    : side === 1
      ? Math.min(...recent.map((x) => x.low)) - slBuf
      : Math.max(...recent.map((x) => x.high)) + slBuf;
  const risk = Math.max(side * (close - rawStop), 0.6 * atr);
  if (!(risk > 0 && risk <= p.maxATR * atr)) return undefined;
  return {
    side,
    tag: isFib ? "FIB" : "EMA",
    stop: close - side * risk,
    level: isFib ? (side === 1 ? high : low) : fast,
  };
}

export function evalPulseCandidate(
  i: number,
  bars: readonly Candle[],
  ema: readonly PulseEmaPoint[],
  state: ReturnType<ReturnType<typeof createPulseTracker>["stepBar"]>,
  width: (b: Candle) => number,
  body: (b: Candle) => number,
  p: FibPulseConfig,
  opts: {
    early: boolean;
    driveDone: boolean;
    fibDone: ReadonlySet<Side>;
    allowFibCe: boolean;
    setups?: FibPulseReplayOptions["setups"];
  },
): PendingPulse | undefined {
  const { b, prev, minute, end, fast, slow, atr, rsi, upCross, downCross, high, low, priorHigh, priorLow, driveATR, driveBars } =
    state;
  const { close, open } = b;
  if (!prev || minute >= entryEnd - 5 || close === open) return undefined;

  const side: Side = close > open ? 1 : -1;
  const ce = side === 1;
  if (ce && opts.setups === "openEmaPe") return undefined;
  const riskATR = opts.early ? driveATR : atr;
  const edge = ce ? b.low : b.high;
  const prior = ce ? priorHigh : priorLow;
  const ratio = body(b);
  let tag: PendingPulse["tag"], level: number, anchor: number;

  if (opts.early) {
    if (
      !p.useDrive ||
      opts.driveDone ||
      minute < sessionOpen + 5 ||
      minute !== sessionOpen + 5 * (driveBars - 1) ||
      !(driveATR > 0) ||
      side * (close - (prior + side * 0.05 * driveATR)) <= 0
    )
      return undefined;
    const strong =
      ratio >= Math.max(0.55, p.minBodyPct) &&
      (ce ? close >= b.high - 0.25 * width(b) : close <= b.low + 0.25 * width(b));
    const follow =
      ce &&
      p.useOpenCeFollow &&
      prev.close > prev.open &&
      b.low > prev.low &&
      body(prev) >= 0.35 &&
      ratio >= 0.35 &&
      close >= b.high - 0.3 * width(b);
    if (!strong && !follow) return undefined;
    tag = "OPEN";
    level = prior;
    anchor = ce ? Math.min(edge, prior) : Math.max(edge, prior);
  } else {
    if (
      minute < end ||
      ratio < p.minBodyPct ||
      side * (fast - slow) <= 0 ||
      side * (close - slow) > p.maxExtATR * atr ||
      (ce ? rsi > 68 : rsi < 32)
    )
      return undefined;
    const boundary = ce ? high : low;
    if (
      p.useFib &&
      opts.setups !== "openEmaPe" &&
      !(ce && !opts.allowFibCe) &&
      !opts.fibDone.has(side) &&
      side * (close - boundary) > 0 &&
      side * (prev.close - boundary) <= 0
    ) {
      tag = "FIB";
      level = boundary;
      anchor = ce ? Math.min(edge, boundary) : Math.max(edge, boundary);
    } else {
      if (
        !p.useEma ||
        Math.abs(fast - slow) < 0.12 * atr ||
        side * (close - fast) <= 0 ||
        (ce ? close <= prev.high : close >= prev.low)
      )
        return undefined;
      const recent = bars.slice(i - 2, i + 1);
      const touch = recent.some((bar, j) =>
        ce ? bar.low <= ema[i - 2 + j]!.fast : bar.high >= ema[i - 2 + j]!.fast,
      );
      if (!touch && i - (ce ? upCross : downCross) > 6) return undefined;
      tag = "EMA";
      level = fast;
      anchor = ce
        ? Math.min(...recent.map((x) => x.low))
        : Math.max(...recent.map((x) => x.high));
    }
  }
  const rawStop = anchor - side * 0.2 * riskATR;
  const risk = Math.max(side * (close - rawStop), 0.6 * riskATR);
  if (risk > 0 && risk <= p.maxATR * riskATR)
    return { side, stop: close - side * risk, tag, level };
  return undefined;
}

export function evalRevCe(
  i: number,
  tick: number,
  state: ReturnType<ReturnType<typeof createPulseTracker>["stepBar"]>,
  width: (b: Candle) => number,
  body: (b: Candle) => number,
  p: FibPulseConfig,
  previousTrade: FibV3Trade | undefined,
  lastExit: number,
  cooling: boolean,
): { watch: boolean; setup?: PendingPulse } {
  const { b, prev, start, minute, end, last, fast, slow, atr, rsi, upCross } = state;
  const { open, close } = b;
  const recentPeStop =
    !!prev &&
    previousTrade?.side === -1 &&
    previousTrade.exit?.reason === "SL" &&
    previousTrade.exit.time >= start &&
    i - lastExit <= 12;
  if (!recentPeStop) return { watch: false };

  const watch =
    minute >= end &&
    minute < entryEnd - 5 &&
    i - lastExit < 12 &&
    (p.allowEarlyReversal || i - lastExit >= 3) &&
    close > open &&
    close > slow &&
    fast <= slow;

  if (
    (!cooling || p.allowEarlyReversal) &&
    minute >= end + 5 &&
    upCross === i &&
    last &&
    prev.close > prev.open &&
    prev.close > last.slow &&
    close > previousTrade.stop &&
    close > prev.high &&
    close > open &&
    body(b) >= Math.max(0.6, p.minBodyPct) &&
    close >= b.high - 0.25 * width(b) &&
    close - slow <= p.maxExtATR * atr &&
    rsi <= 68
  ) {
    const risk = Math.max(close - b.low + tick, 0.6 * atr);
    return {
      watch,
      setup: { side: 1, tag: "REV", stop: close - risk, level: prev.high },
    };
  }
  return { watch };
}

export function collectV42Signals(
  bars: readonly Candle[],
  step: number,
  tick: number,
  p: FibPulseConfig,
): V42Signal[] {
  if (step !== 300 || !Number.isFinite(tick) || tick <= 0) return [];
  const tracker = createPulseTracker(bars, step, tick, p.mEndTime);
  const fibDone = new Set<Side>();
  const signals: V42Signal[] = [];

  for (const [i, b] of bars.entries()) {
    const s = tracker.stepBar(i, b);
    if (s.newDay) fibDone.clear();
    if (!s.continuous || s.minute < s.end || s.minute >= entryEnd) continue;
    const candidate = evalV42Setup(
      i,
      bars,
      tracker.ema,
      s,
      tracker.body(b),
      p,
      fibDone,
    );
    if (!candidate) continue;
    if (candidate.tag === "FIB") fibDone.add(candidate.side);
    signals.push({
      time: b.time,
      confirmed: b.time + step,
      side: candidate.side,
      tag: candidate.tag,
      stop: candidate.stop,
      level: candidate.level,
      labelPrice: candidate.side === 1 ? b.low : b.high,
    });
  }
  return signals;
}

// Input is the broker's normalized, closed candle series, timestamped at bar open.
export function runFibPulse(
  bars: readonly Candle[],
  step: number,
  tick: number,
  p = defaultFibPulse,
  replay: FibPulseReplayOptions = {},
) {
  if (step !== 300) throw Error("Select 5m regular candles for FibPulse Pro.");
  if (!Number.isFinite(tick) || tick <= 0)
    throw Error("Chart tick size is unavailable.");
  const reversal = p.profile === "pulseReversal";
  const v42 = p.profile === "pulseV42";
  const tracker = createPulseTracker(
    bars,
    step,
    tick,
    p.mEndTime,
    replay.ema20On15m,
  );
  const trades: FibV3Trade[] = [];
  const events: FibV3Event[] = [];
  const fibDone = new Set<Side>();
  let pending: PendingPulse | undefined;
  let active: FibV3Trade | undefined;
  let reversalWatch = false;
  let driveDone = false;
  let entries = 0;
  let lastExit = -Infinity;
  let continuous = false;

  for (const [i, b] of bars.entries()) {
    const s = tracker.stepBar(i, b);
    const { prev, newDay, gap, minute, end, atr, rsi, driveATR, ema20 } = s;
    const { open, close } = b;
    continuous = s.continuous;
    events.length = 0;
    if (newDay) {
      entries = 0;
      driveDone = false;
      fibDone.clear();
    }
    if (gap) pending = undefined;

    if (active) {
      updatePulseTrade(active, b, newDay, minute, p.cost);
      if (active.exit) {
        lastExit = i;
        active = undefined;
      }
    }

    const early = !v42 && minute < end && minute < driveEnd;
    const riskATR = early ? driveATR : atr;
    const ready = early || (Number.isFinite(rsi) && atr > 0);
    const canTrade =
      continuous && ready && !active && minute < entryEnd && entries < p.maxTr;
    const cooling = i - lastExit <= 3;

    if (v42) {
      pending = undefined;
      reversalWatch = false;
      if (!canTrade || cooling || minute < end) continue;
      const v42Setup = evalV42Setup(
        i,
        bars,
        tracker.ema,
        s,
        tracker.body(b),
        p,
        fibDone,
      );
      if (!v42Setup) continue;
      const risk = v42Setup.side * (close - v42Setup.stop);
      if (!(risk > 0 && risk <= p.maxATR * atr && risk <= (replay.maxStop ?? Infinity)))
        continue;
      active = {
        side: v42Setup.side,
        setup: v42Setup.tag + " " + direction(v42Setup.side),
        level: v42Setup.level,
        time: b.time,
        confirmed: b.time + step,
        entry: close,
        initialStop: v42Setup.stop,
        stop: v42Setup.stop,
        t1: close + v42Setup.side * risk,
        t2: close + v42Setup.side * p.t2Mult * risk,
        labelPrice: v42Setup.side === 1 ? b.low : b.high,
      };
      trades.push(active);
      entries++;
      if (v42Setup.tag === "FIB") fibDone.add(v42Setup.side);
      events.push({
        time: b.time + step,
        message: active.setup + " signal | ENTRY " + close,
      });
      continue;
    }

    let setup = pending;
    pending = undefined;
    reversalWatch = false;
    if (!canTrade || !prev) continue;

    if (reversal && replay.setups !== "openEmaPe") {
      const rev = evalRevCe(
        i,
        tick,
        s,
        tracker.width,
        tracker.body,
        p,
        trades.at(-1),
        lastExit,
        cooling,
      );
      reversalWatch = rev.watch;
      if (rev.setup) setup = rev.setup;
    }
    if (cooling && setup?.tag !== "REV") continue;
    if (setup) {
      const { side, stop, tag, level } = setup;
      const risk = side * (close - stop);
      const follows =
        side * (close - prev.close) > 0 && side * (close - open) > 0;
      const intact = side === 1 ? b.low > stop : b.high < stop;
      if (
        follows &&
        intact &&
        risk > 0 &&
        risk <= p.maxATR * riskATR &&
        risk <= (replay.maxStop ?? Infinity) &&
        (!replay.ema20On15m || side * (close - ema20) > 0)
      ) {
        active = {
          side,
          setup: tag + " " + direction(side),
          level,
          time: b.time,
          confirmed: b.time + step,
          entry: close,
          initialStop: stop,
          stop,
          t1: close + side * risk,
          t2: close + side * p.t2Mult * risk,
          labelPrice: side === 1 ? b.low : b.high,
        };
        trades.push(active);
        entries++;
        if (tag === "OPEN") driveDone = true;
        if (tag === "FIB") fibDone.add(side);
        events.push({
          time: b.time + step,
          message: active.setup + " signal | ENTRY " + close,
        });
        continue;
      }
    }

    if (cooling) continue;
    pending = evalPulseCandidate(
      i,
      bars,
      tracker.ema,
      s,
      tracker.width,
      tracker.body,
      p,
      {
        early,
        driveDone,
        fibDone,
        allowFibCe: !reversal && replay.setups !== "noFibCe",
        setups: replay.setups,
      },
    );
  }

  const lastBar = bars.at(-1)?.time ?? NaN;
  const status = active
    ? (active.setup === "REV CE" ? "REV CE" : direction(active.side)) + " open"
    : pending
      ? pending.tag + " " + direction(pending.side) + " pending"
      : reversalWatch
        ? "REV CE watch · waiting for next close"
        : continuous
          ? "Waiting for signal"
          : "Load continuous 5m candles from 09:15 IST";
  return {
    trades,
    levels: tracker.levels,
    ema: tracker.ema,
    events,
    status,
    lastBar,
    lastClose: lastBar + step,
    metrics: pulseMetrics(trades),
  };
}

export function pulseMetrics(trades: readonly FibV3Trade[]) {
  let closed = 0,
    wins = 0,
    net = 0,
    profit = 0,
    losses = 0,
    peak = 0,
    drawdown = 0;
  for (const { exit } of trades) {
    if (!exit) continue;
    const { points } = exit;
    closed++;
    if (points > 0) wins++;
    profit += Math.max(0, points);
    losses += Math.max(0, -points);
    net += points;
    peak = Math.max(peak, net);
    drawdown = Math.max(drawdown, peak - net);
  }
  return {
    closed,
    net,
    winPercent: closed ? (100 * wins) / closed : undefined,
    profitFactor: losses ? profit / losses : undefined,
    drawdown,
  };
}
