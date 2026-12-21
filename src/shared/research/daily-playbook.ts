import { dayOpen } from "../chart-strategies";
import type { BigBarEmaConfig, BigBarEmaSignal } from "./big-bar-ema";
import { bigBarEmaPresets, defaultBigBarEmaConfig } from "./big-bar-ema";
import type { OrbProConfig, OrbProRangeInfo, OrbProSignal } from "./orb-pro";
import { defaultOrbProConfig, orbProPresets } from "./orb-pro";
import { sessionDate, type TradeLayer } from "./toolbar-backtest";

export type SessionPhaseId =
  | "pre"
  | "opening"
  | "prime"
  | "lunch"
  | "afternoon"
  | "closing"
  | "closed";

export type SessionPhase = {
  id: SessionPhaseId;
  label: string;
  window: string;
  action: "wait" | "trade" | "skip" | "selective" | "manage";
  headline: string;
  detail: string;
  recommended: string[];
};

/**
 * Maps an epoch timestamp (seconds) to the TradeVision AI daily trading phase (IST).
 * Market session: 09:15 (offset 0) to 15:30 (offset 22500).
 */
export function getSessionPhase(timeSec: number): SessionPhase {
  const open = dayOpen(timeSec);
  const offset = timeSec - open;
  if (offset < 0) {
    return {
      id: "pre",
      label: "Pre-Open",
      window: "Before 09:15 IST",
      action: "wait",
      headline: "Market not open yet",
      detail: "Plan key levels (PDH/PDL/PDC) and check expected opening gap.",
      recommended: ["Mark PDH / PDL / PDC"],
    };
  }
  if (offset < 900) {
    return {
      id: "opening",
      label: "Observe Only",
      window: "09:15–09:30 IST",
      action: "wait",
      headline: "Do not trade — let 15m ORB form",
      detail: "Watch opening range width, gap vs PDC, and PDH/PDL proximity.",
      recommended: ["No new entries", "Wait for 09:30 close"],
    };
  }
  if (offset < 9000) {
    return {
      id: "prime",
      label: "Prime Window",
      window: "09:30–11:45 IST",
      action: "trade",
      headline: "Best daily opportunity window",
      detail:
        "Primary: 15m ORB Pro (Retest/Reversal/All Confirm). Secondary: Big Bar + 9/15 EMA Pro once trend & ADX ≥ 18 confirm.",
      recommended: ["15m ORB Pro", "Big Bar + 9/15 EMA Pro"],
    };
  }
  if (offset < 14400) {
    return {
      id: "lunch",
      label: "Lunch Chop · Skip",
      window: "11:45–13:15 IST",
      action: "skip",
      headline: "Highest SL-hit window — skip new trades",
      detail:
        "Keep Skip Lunch Chop ON. Only manage or trail existing positions.",
      recommended: ["Pause new entries", "Trail open trades"],
    };
  }
  if (offset < 19800) {
    return {
      id: "afternoon",
      label: "Selective Afternoon",
      window: "13:15–14:45 IST",
      action: "selective",
      headline: "Grade A / A+ & ★HC setups only",
      detail:
        "Prefer PDH/PDL confluence or clean trend continuation. Skip choppy range entries.",
      recommended: ["A / A+ only", "★HC PDH/PDL confluence"],
    };
  }
  if (offset < 22500) {
    return {
      id: "closing",
      label: "No New Entries",
      window: "14:45–15:30 IST",
      action: "manage",
      headline: "Closing window — manage open trades only",
      detail: "Book or trail intraday positions before 15:30 IST close.",
      recommended: ["Exit / trail only"],
    };
  }
  return {
    id: "closed",
    label: "Session Closed",
    window: "After 15:30 IST",
    action: "wait",
    headline: "Market closed — review & backtest",
    detail:
      "Compare 15m ORB Only vs Big Bar Only in Strategy Backtest (3–6 months Calendar View).",
    recommended: ["Run 3–6M Backtest", "Log green/red days & Max DD"],
  };
}

export type StrategyPlaybookRow = {
  id: string;
  strategy: string;
  bestMarket: string;
  whenToSkip: string;
  bestWindow: string;
  presetHint: string;
  layer: TradeLayer;
};

export const strategyPlaybookRows: readonly StrategyPlaybookRow[] = [
  {
    id: "orb-pro",
    strategy: "15m ORB Pro (Breakout + Retest + Momentum + Reversal)",
    bestMarket:
      "Almost daily usable — Breakout/Momentum on trend days, Retest on normal days, Reversal on fakeout days.",
    whenToSkip:
      "Too narrow/wide opening range or huge gap (auto filter skips).",
    bestWindow: "09:30–11:45 & 13:15–14:45 IST",
    presetHint: "All Confirm / High Win-Rate (1R Book)",
    layer: "orb",
  },
  {
    id: "bigbar-ema",
    strategy: "Big Bar + 9/15 EMA Pro",
    bestMarket: "Clean trending days (ADX ≥ 18, clear EMA 9/15 slope).",
    whenToSkip:
      "Sideways chop market (ADX / slope gate blocks fakeouts automatically).",
    bestWindow: "09:30–11:45 & 13:15–14:45 IST",
    presetHint: "Balanced (1:2 R:R) / Strict",
    layer: "bigbar",
  },
  {
    id: "sweep",
    strategy: "Liquidity Sweep + CHoCH",
    bestMarket:
      "Stop-hunt / range-bound days when price sweeps swing H/L or PDH/PDL and reverses.",
    whenToSkip: "One-sided strong breakout trend days.",
    bestWindow: "09:30–14:30 IST",
    presetHint: "Precision Sweep ON",
    layer: "sweep",
  },
  {
    id: "fvg-scalp",
    strategy: "FVG / Morning Scalp",
    bestMarket: "Quick pullback entry after an impulsive morning move.",
    whenToSkip: "Choppy small candles & mid-day flat range.",
    bestWindow: "09:30–11:00 IST",
    presetHint: "Morning Scalp (1m/5m)",
    layer: "scalp",
  },
];

export const dailyRoutineSteps = [
  {
    window: "09:15–09:30",
    title: "Observe Only",
    detail: "Trade mat lo — 15m ORB banne do aur gap / PDH-PDL dekho.",
  },
  {
    window: "09:30–11:45",
    title: "Prime Window",
    detail:
      "Primary: 15m ORB Pro (All Confirm / High Win-Rate 1R Book). Trend confirm hone par Big Bar + 9/15 EMA Pro.",
  },
  {
    window: "11:45–13:15",
    title: "Skip Lunch Chop",
    detail: "Lunch chop filter ON rakho — yahan sabse zyada SL hit hote hain.",
  },
  {
    window: "13:15–14:45",
    title: "Selective Afternoon",
    detail: "Sirf A / A+ ya ★HC PDH/PDL confluence setups lo.",
  },
  {
    window: "Hard Rule",
    title: "Max 1–2 Trades · Stop After 1 SL",
    detail:
      "Loss days chhote rakhna aur max 2 trades/day follow karna daily consistency lata hai.",
  },
] as const;

export type NiftyPresetGuide = {
  id: string;
  label: string;
  timeframe: "1m" | "5m" | "1m / 5m";
  layers: TradeLayer[];
  focus: string;
  settings: string;
  orbPatch?: Partial<OrbProConfig>;
  bigBarPatch?: Partial<BigBarEmaConfig>;
};

export const niftyPresetGuides: readonly NiftyPresetGuide[] = [
  {
    id: "orb-low-loss",
    label: "15m ORB Low Loss",
    timeframe: "5m",
    layers: ["orb"],
    focus: "Lowest fakeout rate — Retest + Sweep Reversal (no Failed Breakout), ★SUPER Psych/PDH-PDL boost",
    settings: "5m · 15m HTF + EMA50 · No chasing · Trail BE @ 0.8R + 50% @ 1R · 1:1.5 R:R · 1 SL stop",
    orbPatch: {
      ...orbProPresets.lowLoss.patch,
      enabled: true,
    },
  },
  {
    id: "orb-only-5m",
    label: "15m ORB Only (Pro)",
    timeframe: "5m",
    layers: ["orb"],
    focus: "Best all-weather daily baseline (Breakout + Retest + Mom + Rev)",
    settings: "5m · Grade A+ · ADX 16–55 · Lunch skip · 1:2 R:R · Max 2/day · 1 SL stop",
    orbPatch: {
      ...orbProPresets.allConfirm.patch,
      enabled: true,
      maxSignalsPerDay: 2,
      stopDayAfterLoss: true,
      skipLunchChop: true,
    },
  },
  {
    id: "bigbar-only-5m",
    label: "Big Bar Only (Balanced)",
    timeframe: "5m",
    layers: ["bigbar"],
    focus: "Best for clean trending NIFTY days (fewer trades, cleaner trends)",
    settings: "5m · EMA 9/15 · ADX 18–50 · DI align · 1:2 R:R · Max 2/day · 1 SL stop",
    bigBarPatch: {
      ...bigBarEmaPresets.balanced.patch,
      enabled: true,
      maxSignalsPerDay: 2,
      stopDayAfterLoss: true,
      skipLunchChop: true,
    },
  },
  {
    id: "orb-high-wr",
    label: "High Win-Rate (1R Book)",
    timeframe: "5m",
    layers: ["orb"],
    focus: "Highest consistency — Retest + Reversal only, 50% booked @ 1R + SL→BE",
    settings: "5m · 1:1.5 R:R · 1 best trade/day · Stop after 1W/1L",
    orbPatch: {
      ...orbProPresets.highWinRate.patch,
      enabled: true,
    },
  },
  {
    id: "orb-scalp-10-20",
    label: "ORB Scalp (10/20 Prem)",
    timeframe: "1m / 5m",
    layers: ["orb"],
    focus: "Fixed ATM option risk/reward (10p SL / 20p TGT @ 0.50Δ)",
    settings: "1m/5m · 20 idx SL / 40 idx TGT · Trail BE · Fees included",
    orbPatch: {
      ...orbProPresets.scalp.patch,
      enabled: true,
      maxSignalsPerDay: 2,
      stopDayAfterLoss: true,
      skipLunchChop: true,
    },
  },
  {
    id: "bigbar-scalp-10-20",
    label: "Big Bar Scalp (10/20)",
    timeframe: "1m / 5m",
    layers: ["bigbar"],
    focus: "Momentum scalping on strong Big Bar breakouts (10/20 prem)",
    settings: "1m/5m · 20 idx SL / 40 idx TGT · ADX 18–50 · Fees included",
    bigBarPatch: {
      ...bigBarEmaPresets.scalp.patch,
      enabled: true,
      maxSignalsPerDay: 2,
      stopDayAfterLoss: true,
      skipLunchChop: true,
    },
  },
];

/**
 * Generates the exact "Daily Pro Routine" config applied by the 1-click button.
 */
export function dailyRoutineConfig(): {
  layers: TradeLayer[];
  orbPro: OrbProConfig;
  bigBarEma: BigBarEmaConfig;
} {
  return {
    layers: ["orb", "bigbar", "sweep", "fvg", "scalp"],
    orbPro: {
      ...defaultOrbProConfig,
      ...orbProPresets.allConfirm.patch,
      enabled: true,
      maxSignalsPerDay: 2,
      stopDayAfterLoss: true,
      skipLunchChop: true,
      minGrade: "A",
      trailingToBreakeven: true,
    },
    bigBarEma: {
      ...defaultBigBarEmaConfig,
      ...bigBarEmaPresets.balanced.patch,
      enabled: true,
      maxSignalsPerDay: 2,
      stopDayAfterLoss: true,
      skipLunchChop: true,
      minGrade: "A",
      trailingToBreakeven: true,
    },
  };
}

export type MarketRegimeId = "trending" | "range-trap" | "choppy" | "balanced";

export type MarketRegimeResult = {
  id: MarketRegimeId;
  label: string;
  action: "trade" | "wait" | "selective";
  reason: string;
  primaryStrategy: string;
  avoidStrategy: string;
};

export function classifyMarketRegime(input: {
  timeSec: number;
  range?: OrbProRangeInfo;
  close?: number;
  ema9?: number;
  ema15?: number;
  adx?: number;
  hasReversal?: boolean;
}): MarketRegimeResult {
  const phase = getSessionPhase(input.timeSec);
  if (phase.id === "opening") {
    return {
      id: "choppy",
      label: "Opening · Wait",
      action: "wait",
      reason: "09:15–09:30 opening range is still forming.",
      primaryStrategy: "Observe only (gap & PDH/PDL)",
      avoidStrategy: "All early entries",
    };
  }
  if (phase.id === "lunch") {
    return {
      id: "choppy",
      label: "Lunch Chop",
      action: "wait",
      reason: "11:45–13:15 IST is historically the highest SL-hit window.",
      primaryStrategy: "Skip new entries · manage open trades",
      avoidStrategy: "Breakout & Scalp entries",
    };
  }
  if (input.range && input.range.status === "gap-exhausted") {
    return {
      id: "choppy",
      label: "Gap Exhausted",
      action: "selective",
      reason: input.range.reason ?? "Huge opening gap — avoid chasing.",
      primaryStrategy: "Wait for Liquidity Sweep / Reversal",
      avoidStrategy: "Direct ORB Breakout",
    };
  }
  if (input.range && input.range.status === "wide") {
    return {
      id: "choppy",
      label: "Wide ORB · Caution",
      action: "selective",
      reason: input.range.reason ?? "Opening range already stretched.",
      primaryStrategy: "Retest / Reversal only (tight SL)",
      avoidStrategy: "Wide-stop direct breakouts",
    };
  }
  const emaGapPct =
    input.close && input.ema9 !== undefined && input.ema15 !== undefined && input.close > 0
      ? Math.abs(input.ema9 - input.ema15) / input.close
      : 0;
  const adx = input.adx;

  if (
    (adx !== undefined && adx >= 18) &&
    emaGapPct >= 0.0003
  ) {
    return {
      id: "trending",
      label: "Trending Day",
      action: "trade",
      reason: `ADX ${adx.toFixed(1)} ≥ 18 with clear EMA 9/15 separation (${(emaGapPct * 100).toFixed(3)}%).`,
      primaryStrategy: "15m ORB Pro (BRK/MOM) + Big Bar + 9/15 EMA Pro",
      avoidStrategy: "Counter-trend reversals",
    };
  }

  if (
    input.hasReversal ||
    input.range?.status === "narrow" ||
    (adx !== undefined && adx < 16)
  ) {
    return {
      id: "range-trap",
      label: "Range / Trap Day",
      action: "selective",
      reason: input.hasReversal
        ? "Failed breakout / reversal signal detected around ORB edge."
        : input.range?.status === "narrow"
          ? "Tight ORB — prone to stop-hunts before real expansion."
          : `Low ADX (${adx?.toFixed(1) ?? "—"} < 16) suggests range/chop.`,
      primaryStrategy: "15m ORB Pro (Retest/Reversal) + Liquidity Sweep",
      avoidStrategy: "Big Bar & direct chase breakouts",
    };
  }

  return {
    id: "balanced",
    label: "Balanced / Active",
    action: "trade",
    reason: "Normal volatility — wait for confirmed candle + trend alignment.",
    primaryStrategy: "15m ORB Pro (Retest / All Confirm)",
    avoidStrategy: "Grade B low-conviction setups",
  };
}

export type DailyRulesStatus = {
  tradesToday: number;
  maxTrades: number;
  lossesToday: number;
  winsToday: number;
  pnlToday: number;
  status: "active" | "caution" | "limit" | "stopped-loss";
  message: string;
};

export function evaluateDailyRules(
  orbSignals: readonly OrbProSignal[] = [],
  bbSignals: readonly BigBarEmaSignal[] = [],
  daySec?: number,
  maxTrades = 2,
  stopAfterLoss = true,
): DailyRulesStatus {
  const seen = new Set<string>();
  const combined: {
    id: string;
    day: number;
    outcome: string;
    points?: number;
  }[] = [];
  for (const s of [...orbSignals, ...bbSignals]) {
    if (seen.has(s.id)) continue;
    if (daySec !== undefined && s.day !== daySec) continue;
    seen.add(s.id);
    combined.push({
      id: s.id,
      day: s.day,
      outcome: s.settlement.outcome,
      points: s.settlement.points,
    });
  }
  const tradesToday = combined.length;
  const lossesToday = combined.filter(
    (s) => s.outcome === "stop" || (s.points !== undefined && s.points < 0),
  ).length;
  const winsToday = combined.filter(
    (s) => s.points !== undefined && s.points > 0,
  ).length;
  const pnlToday = Number(
    combined.reduce((acc, s) => acc + (s.points ?? 0), 0).toFixed(2),
  );

  if (stopAfterLoss && lossesToday >= 1) {
    return {
      tradesToday,
      maxTrades,
      lossesToday,
      winsToday,
      pnlToday,
      status: "stopped-loss",
      message: "STOP FOR DAY — 1 SL hit (hard discipline rule)",
    };
  }
  if (tradesToday >= maxTrades) {
    return {
      tradesToday,
      maxTrades,
      lossesToday,
      winsToday,
      pnlToday,
      status: "limit",
      message: `Daily cap reached (${tradesToday}/${maxTrades} trades)`,
    };
  }
  if (tradesToday > 0) {
    return {
      tradesToday,
      maxTrades,
      lossesToday,
      winsToday,
      pnlToday,
      status: "caution",
      message: `${maxTrades - tradesToday} trade(s) remaining today (A/A+ only)`,
    };
  }
  return {
    tradesToday,
    maxTrades,
    lossesToday,
    winsToday,
    pnlToday,
    status: "active",
    message: `Ready · max ${maxTrades} quality trades/day`,
  };
}

export type StrategyComparisonRow = {
  key: string;
  label: string;
  trades: number;
  resolved: number;
  winRate: number | null;
  pnl: number;
  maxDrawdown: number;
  profitFactor: number | null;
  greenDays: number;
  redDays: number;
  flatDays: number;
};

/**
 * Computes side-by-side Green/Red day counts, Max DD, Win%, PF, and Net P&L
 * grouped by strategy bucket (merging "15m ORB" + "15m ORB Reversal" into "15m ORB Pro").
 */
export function compareBacktestStrategies(
  trades: readonly {
    strategy: string;
    confirmed: number;
    points?: number;
    netInr?: number;
  }[],
  useInr = false,
): StrategyComparisonRow[] {
  const buckets = new Map<
    string,
    { label: string; rows: typeof trades[number][] }
  >();
  for (const t of trades) {
    const key =
      t.strategy === "15m ORB" || t.strategy === "15m ORB Reversal"
        ? "15m ORB"
        : t.strategy;
    const label = key === "15m ORB" ? "15m ORB (All)" : key;
    const bucket = buckets.get(key) ?? { label, rows: [] };
    bucket.rows.push(t);
    buckets.set(key, bucket);
  }

  const out: StrategyComparisonRow[] = [];
  for (const [key, { label, rows }] of buckets) {
    const ordered = [...rows].sort((a, b) => a.confirmed - b.confirmed);
    const dayPnl = new Map<string, number>();
    let resolved = 0;
    let wins = 0;
    let grossProfit = 0;
    let grossLoss = 0;
    let equity = 0;
    let peak = 0;
    let maxDrawdown = 0;

    for (const r of ordered) {
      const val = useInr ? r.netInr : r.points;
      if (val === undefined || !Number.isFinite(val)) continue;
      resolved++;
      equity += val;
      if (equity > peak) peak = equity;
      const dd = peak - equity;
      if (dd > maxDrawdown) maxDrawdown = dd;
      if (val > 0) {
        wins++;
        grossProfit += val;
      } else if (val < 0) {
        grossLoss += Math.abs(val);
      }
      const d = sessionDate(r.confirmed - 1);
      dayPnl.set(d, (dayPnl.get(d) ?? 0) + val);
    }

    let greenDays = 0;
    let redDays = 0;
    let flatDays = 0;
    for (const p of dayPnl.values()) {
      if (p > 0) greenDays++;
      else if (p < 0) redDays++;
      else flatDays++;
    }

    out.push({
      key,
      label,
      trades: rows.length,
      resolved,
      winRate: resolved ? Number(((wins / resolved) * 100).toFixed(1)) : null,
      pnl: Number(equity.toFixed(2)),
      maxDrawdown: Number(maxDrawdown.toFixed(2)),
      profitFactor:
        grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : null,
      greenDays,
      redDays,
      flatDays,
    });
  }

  return out.sort((a, b) => b.pnl - a.pnl);
}
