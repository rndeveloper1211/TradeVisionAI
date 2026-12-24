import { dayOpen, type Candle } from "../chart-strategies";
import type { Mark } from "../../main/browser/five-minute-patterns";

export type PdhPdlFib = {
  day: number; // IST session open timestamp for active day
  prevDay: number; // IST session open timestamp of anchor previous day
  pdh: number; // 1.0
  pdl: number; // 0.0
  range: number;
  l382: number;
  l500: number;
  l618: number;
  l786: number;
  extUp: number; // 1.618
  extDown: number; // -0.618
  brokeHigh: boolean;
  brokeLow: boolean;
};

export type AutoFibSetupKind =
  | "PDH Reversal"
  | "PDL Reversal"
  | "Golden Zone Bounce"
  | "Fib Breakout";

export type AutoFibOutcome =
  | "target"
  | "stop"
  | "breakeven"
  | "expired"
  | "active"
  | "ambiguous";

export type AutoFibSignal = {
  id: string;
  day: number;
  kind: AutoFibSetupKind;
  side: 1 | -1;
  entryBarTime: number;
  confirmed: number;
  entry: number;
  stop: number;
  target: number;
  risk: number;
  rewardRatio: number;
  outcome: AutoFibOutcome;
  exitTime?: number;
  exitPrice?: number;
  points?: number;
  trailedToBreakeven: boolean;
};

export type AutoFibSummary = {
  totalTrades: number;
  wins: number;
  losses: number;
  breakeven: number;
  winRate: number | null;
  totalPnl: number;
};

export type AutoFibResult = {
  fib: PdhPdlFib | null;
  signals: AutoFibSignal[];
  summary: AutoFibSummary;
};

const SESSION_LEN = 22500;
const WINDOW_START_OFFSET = 300; // 09:20 IST (skip opening 09:15 bar)
const WINDOW_END_OFFSET = 19800; // 14:45 IST
const MAX_RISK_PCT = 0.004; // 0.4%
const MIN_RR = 1.5;
const MAX_SIGNALS_PER_DAY = 2;

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/**
 * Previous completed session ke PDL (0) → PDH (1) se Auto-Fib calculate karta hai.
 * Sirf zaroori levels rakhta hai: 0, 0.382, 0.5, 0.618, 0.786, 1.0 (+ dynamic 1.618 / -0.618).
 */
export function calcPdhPdlFib(
  bars: readonly Candle[],
  activeDay: number,
): PdhPdlFib | null {
  let prevDay: number | undefined;
  let pdh = -Infinity;
  let pdl = Infinity;
  let todayHigh = -Infinity;
  let todayLow = Infinity;

  for (const b of bars) {
    const d = dayOpen(b.time);
    if (d === activeDay) {
      todayHigh = Math.max(todayHigh, b.high);
      todayLow = Math.min(todayLow, b.low);
    } else if (d < activeDay) {
      if (prevDay === undefined || d > prevDay) {
        prevDay = d;
        pdh = b.high;
        pdl = b.low;
      } else if (d === prevDay) {
        pdh = Math.max(pdh, b.high);
        pdl = Math.min(pdl, b.low);
      }
    }
  }

  if (prevDay === undefined || !Number.isFinite(pdh) || !Number.isFinite(pdl)) {
    return null;
  }
  const range = pdh - pdl;
  if (range <= 0) return null;

  const level = (r: number) => round2(pdl + range * r);
  return {
    day: activeDay,
    prevDay,
    pdh: round2(pdh),
    pdl: round2(pdl),
    range: round2(range),
    l382: level(0.382),
    l500: level(0.5),
    l618: level(0.618),
    l786: level(0.786),
    extUp: level(1.618),
    extDown: level(-0.618),
    brokeHigh: todayHigh >= pdh,
    brokeLow: todayLow <= pdl,
  };
}

/**
 * Check karta hai ki koi price key Fib level ke paas hai ya nahi (ORB confluence tag ke liye).
 */
export function fibConfluenceLabel(
  price: number,
  fib: PdhPdlFib | null,
): string | undefined {
  if (!fib || fib.range <= 0) return undefined;
  const tol = fib.range * 0.04;
  if (Math.abs(price - fib.pdh) <= tol) return "Fib 1.0 (PDH)";
  if (Math.abs(price - fib.pdl) <= tol) return "Fib 0.0 (PDL)";
  if (price >= fib.l500 - tol && price <= fib.l618 + tol) return "Fib GZ 0.5–0.618";
  if (Math.abs(price - fib.l786) <= tol) return "Fib 0.786";
  if (Math.abs(price - fib.l382) <= tol) return "Fib 0.382";
  return undefined;
}

function settleFibSignal(
  sig: Pick<AutoFibSignal, "side" | "confirmed" | "entry" | "stop" | "target" | "risk">,
  bars: readonly Candle[],
  startIndex: number,
  step: number,
): Pick<AutoFibSignal, "outcome" | "exitTime" | "exitPrice" | "points" | "trailedToBreakeven"> {
  const day = dayOpen(sig.confirmed - 1);
  const sessionEnd = day + SESSION_LEN;
  let activeStop = sig.stop;
  let trailed = false;
  const oneR = sig.entry + sig.side * sig.risk;

  for (let j = startIndex; j < bars.length; j++) {
    const b = bars[j]!;
    if (b.time < sig.confirmed) continue;
    if (b.time >= sessionEnd || dayOpen(b.time) !== day) break;

    const hitStop = sig.side === 1 ? b.low <= activeStop : b.high >= activeStop;
    const hitTarget = sig.side === 1 ? b.high >= sig.target : b.low <= sig.target;

    if (sig.side * (b.open - activeStop) <= 0) {
      const pts = sig.side * (b.open - sig.entry);
      return {
        outcome: trailed && Math.abs(pts) < 0.05 ? "breakeven" : "stop",
        exitTime: b.time,
        exitPrice: round2(b.open),
        points: round2(pts),
        trailedToBreakeven: trailed,
      };
    }
    if (sig.side * (b.open - sig.target) >= 0) {
      const pts = sig.side * (b.open - sig.entry);
      return {
        outcome: "target",
        exitTime: b.time,
        exitPrice: round2(b.open),
        points: round2(pts),
        trailedToBreakeven: trailed,
      };
    }
    if (hitStop && hitTarget) {
      return { outcome: "ambiguous", exitTime: b.time, trailedToBreakeven: trailed };
    }
    if (hitStop) {
      const pts = sig.side * (activeStop - sig.entry);
      return {
        outcome: trailed ? "breakeven" : "stop",
        exitTime: b.time,
        exitPrice: round2(activeStop),
        points: round2(pts),
        trailedToBreakeven: trailed,
      };
    }
    if (hitTarget) {
      const pts = sig.side * (sig.target - sig.entry);
      return {
        outcome: "target",
        exitTime: b.time,
        exitPrice: round2(sig.target),
        points: round2(pts),
        trailedToBreakeven: trailed,
      };
    }
    if (!trailed) {
      const hitOneR = sig.side === 1 ? b.high >= oneR : b.low <= oneR;
      if (hitOneR) {
        activeStop = sig.entry;
        trailed = true;
      }
    }
    if (b.time + step >= sessionEnd) {
      const pts = sig.side * (b.close - sig.entry);
      return {
        outcome: "expired",
        exitTime: b.time,
        exitPrice: round2(b.close),
        points: round2(pts),
        trailedToBreakeven: trailed,
      };
    }
  }
  return { outcome: "active", trailedToBreakeven: trailed };
}

/**
 * 3 zero-repaint Auto-Fib signals (sirf closed candles par):
 * 1) PDH / PDL Reversal (wick rejection at 1.0 / 0.0)
 * 2) Golden Zone Bounce (0.5 – 0.618 rejection)
 * 3) Fib Breakout (strong close beyond 1.0 / 0.0 → target 1.618 / -0.618)
 */
export function runAutoFibStrategy(
  rawBars: readonly Candle[],
  activeDay: number,
  step = 300,
): AutoFibResult {
  const bars = [...rawBars].sort((a, b) => a.time - b.time);
  const fib = calcPdhPdlFib(bars, activeDay);
  const emptySummary: AutoFibSummary = {
    totalTrades: 0,
    wins: 0,
    losses: 0,
    breakeven: 0,
    winRate: null,
    totalPnl: 0,
  };
  if (!fib) return { fib: null, signals: [], summary: emptySummary };

  const signals: AutoFibSignal[] = [];
  const band = fib.range * 0.04;
  const buffer = Math.max(0.01, fib.range * 0.03);
  let activeExitTime = -1;
  let stoppedForDay = false;

  const tryEmit = (
    i: number,
    bar: Candle,
    kind: AutoFibSetupKind,
    side: 1 | -1,
    rawStop: number,
    rawTarget: number,
  ) => {
    const entry = round2(bar.close);
    const stop = round2(rawStop);
    const risk = round2(side * (entry - stop));
    if (risk <= 0 || risk / entry > MAX_RISK_PCT) return false;
    const reward = side * (rawTarget - entry);
    const target =
      reward >= risk * MIN_RR
        ? round2(rawTarget)
        : round2(entry + side * risk * MIN_RR);
    const rewardRatio = round2((side * (target - entry)) / risk);
    if (target <= 0 || rewardRatio < MIN_RR) return false;

    const settled = settleFibSignal(
      { side, confirmed: bar.time + step, entry, stop, target, risk },
      bars,
      i + 1,
      step,
    );
    signals.push({
      id: `autofib-${bar.time}-${kind}`,
      day: activeDay,
      kind,
      side,
      entryBarTime: bar.time,
      confirmed: bar.time + step,
      entry,
      stop,
      target,
      risk,
      rewardRatio,
      ...settled,
    });
    activeExitTime = settled.exitTime ?? Number.MAX_SAFE_INTEGER;
    if (settled.outcome === "stop") stoppedForDay = true;
    return true;
  };

  for (let i = 1; i < bars.length; i++) {
    const bar = bars[i]!;
    const prev = bars[i - 1]!;
    if (dayOpen(bar.time) !== activeDay) continue;
    if (dayOpen(prev.time) === activeDay && prev.time + step !== bar.time) continue;
    if (
      bar.time < activeDay + WINDOW_START_OFFSET ||
      bar.time + step >= activeDay + WINDOW_END_OFFSET
    )
      continue;
    if (signals.length >= MAX_SIGNALS_PER_DAY || stoppedForDay) break;
    if (activeExitTime > 0 && bar.time <= activeExitTime) continue;

    const span = bar.high - bar.low;
    if (span <= 0) continue;
    const body = Math.abs(bar.close - bar.open);
    const upperWick = bar.high - Math.max(bar.open, bar.close);
    const lowerWick = Math.min(bar.open, bar.close) - bar.low;

    // 1. PDH Reversal (SELL) / PDL Reversal (BUY)
    if (
      bar.high >= fib.pdh - band &&
      bar.close < fib.pdh &&
      bar.close < bar.open &&
      upperWick >= 0.35 * span
    ) {
      if (tryEmit(i, bar, "PDH Reversal", -1, bar.high + buffer, fib.l618))
        continue;
    }
    if (
      bar.low <= fib.pdl + band &&
      bar.close > fib.pdl &&
      bar.close > bar.open &&
      lowerWick >= 0.35 * span
    ) {
      if (tryEmit(i, bar, "PDL Reversal", 1, bar.low - buffer, fib.l382))
        continue;
    }

    // 2. Fib Breakout (strong momentum close beyond PDH / PDL → target 1.618 / -0.618)
    if (
      prev.close <= fib.pdh &&
      bar.close > fib.pdh &&
      bar.close > bar.open &&
      body >= 0.6 * span
    ) {
      const sl = Math.max(bar.low, fib.l786);
      if (tryEmit(i, bar, "Fib Breakout", 1, sl - buffer, fib.extUp)) continue;
    }
    if (
      prev.close >= fib.pdl &&
      bar.close < fib.pdl &&
      bar.close < bar.open &&
      body >= 0.6 * span
    ) {
      const sl = Math.min(bar.high, fib.l382);
      if (tryEmit(i, bar, "Fib Breakout", -1, sl + buffer, fib.extDown))
        continue;
    }

    // 3. Golden Zone Bounce (0.5 – 0.618)
    if (
      bar.low <= fib.l618 &&
      bar.low >= fib.l500 - band &&
      bar.close > fib.l618 &&
      bar.close > bar.open &&
      lowerWick >= 0.3 * span
    ) {
      if (
        tryEmit(
          i,
          bar,
          "Golden Zone Bounce",
          1,
          Math.min(bar.low, fib.l500) - buffer,
          fib.pdh,
        )
      )
        continue;
    }
    if (
      bar.high >= fib.l500 &&
      bar.high <= fib.l618 + band &&
      bar.close < fib.l500 &&
      bar.close < bar.open &&
      upperWick >= 0.3 * span
    ) {
      if (
        tryEmit(
          i,
          bar,
          "Golden Zone Bounce",
          -1,
          Math.max(bar.high, fib.l618) + buffer,
          fib.pdl,
        )
      )
        continue;
    }
  }

  const resolved = signals.filter((s) => s.points !== undefined);
  const wins = resolved.filter((s) => s.points! > 0).length;
  const losses = resolved.filter((s) => s.points! < 0).length;
  const breakeven = resolved.length - wins - losses;
  const totalPnl = round2(resolved.reduce((acc, s) => acc + s.points!, 0));
  return {
    fib,
    signals,
    summary: {
      totalTrades: signals.length,
      wins,
      losses,
      breakeven,
      winRate: resolved.length ? round2((wins / resolved.length) * 100) : null,
      totalPnl,
    },
  };
}

/**
 * Clean, minimal Auto-Fib chart drawings — sirf zaroori levels, zero rainbow clutter!
 * Uses group: "orb" so it works seamlessly with Flash's existing syncLayer pipeline.
 */
export function buildAutoFibMarks(
  bars: readonly Candle[],
  result: AutoFibResult,
  viewFrom: number,
  viewTo: number,
  step = 300,
): Mark[] {
  const { fib, signals } = result;
  if (!fib) return [];
  const todayBars = bars.filter(
    (b) => dayOpen(b.time) === fib.day && b.time <= viewTo,
  );
  if (todayBars.length < 2) return [];
  const start = Math.max(viewFrom, todayBars[0]!.time);
  const end = todayBars.at(-1)!.time;
  if (end <= start) return [];

  const marks: Mark[] = [];

  // 1. Golden Zone (0.5 – 0.618) subtle shaded band
  marks.push({
    group: "orb",
    shape: "rectangle",
    text: "Fib Golden Zone 0.5–0.618",
    color: "#d97706",
    direction: "bullish",
    points: [
      { time: start, price: fib.l500 },
      { time: end, price: fib.l618 },
    ],
  });

  // 2. Only necessary levels (0.236, 2.618, etc. removed!)
  const levels: [string, number, string, boolean][] = [
    [`PDH 1.0 · ${fib.pdh.toFixed(2)}`, fib.pdh, "#dc2626", false],
    [`0.786 · ${fib.l786.toFixed(2)}`, fib.l786, "#0891b2", true],
    [`0.618 · ${fib.l618.toFixed(2)}`, fib.l618, "#d97706", false],
    [`0.5 · ${fib.l500.toFixed(2)}`, fib.l500, "#b45309", true],
    [`0.382 · ${fib.l382.toFixed(2)}`, fib.l382, "#ea580c", true],
    [`PDL 0.0 · ${fib.pdl.toFixed(2)}`, fib.pdl, "#16a34a", false],
  ];
  if (fib.brokeHigh) {
    levels.unshift([
      `1.618 · ${fib.extUp.toFixed(2)}`,
      fib.extUp,
      "#2563eb",
      true,
    ]);
  }
  if (fib.brokeLow) {
    levels.push([
      `-0.618 · ${fib.extDown.toFixed(2)}`,
      fib.extDown,
      "#2563eb",
      true,
    ]);
  }

  for (const [label, price, color, dashed] of levels) {
    marks.push({
      group: "orb",
      shape: "trend_line",
      text: label,
      color,
      dashed,
      points: [
        { time: start, price },
        { time: end, price },
      ],
    });
    marks.push({
      group: "orb",
      shape: "text",
      text: label,
      color,
      points: [{ time: end, price }],
    });
  }

  // 3. Confirmed Fib signals + dashed SL / TGT + Hit labels
  for (const s of signals) {
    if (s.entryBarTime < viewFrom) continue;
    const up = s.side === 1;
    const color = up ? "#16a34a" : "#dc2626";
    marks.push({
      group: "orb",
      shape: up ? "arrow_up" : "arrow_down",
      text: `${s.kind} ${up ? "BUY" : "SELL"} ${s.entry.toFixed(2)}`,
      color,
      points: [{ time: s.entryBarTime, price: s.entry }],
    });
    const lineEnd = Math.max(s.entryBarTime + step, s.exitTime ?? end);
    if (lineEnd > s.entryBarTime) {
      marks.push({
        group: "orb",
        shape: "trend_line",
        text: `Fib SL ${s.stop.toFixed(2)}`,
        color: "#dc2626",
        dashed: true,
        points: [
          { time: s.entryBarTime, price: s.stop },
          { time: lineEnd, price: s.stop },
        ],
      });
      marks.push({
        group: "orb",
        shape: "trend_line",
        text: `Fib TGT ${s.target.toFixed(2)}`,
        color: "#16a34a",
        dashed: true,
        points: [
          { time: s.entryBarTime, price: s.target },
          { time: lineEnd, price: s.target },
        ],
      });
    }
    if (s.outcome !== "active" && s.exitTime !== undefined) {
      marks.push({
        group: "orb",
        shape: "text",
        text:
          s.outcome === "target"
            ? "Fib TGT Hit"
            : s.outcome === "stop"
              ? "Fib SL Hit"
              : s.outcome === "breakeven"
                ? "Fib BE Hit"
                : "Fib EOD",
        color:
          s.outcome === "target"
            ? "#16a34a"
            : s.outcome === "stop"
              ? "#dc2626"
              : "#d97706",
        points: [
          { time: s.exitTime, price: round2(s.exitPrice ?? s.entry) },
        ],
      });
    }
  }

  return marks;
}
