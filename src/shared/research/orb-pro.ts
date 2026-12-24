import { z } from "zod";
import { levelSetupNames, OrbLevelTracker, type LevelSetup } from "./orb-level-setups";
import { sessionVolumeStats } from "./indicators";
import { dayOpen, type Candle } from "../chart-strategies";
import {
  calcADX,
  calcATR,
  calcEMA,
  calcSupertrend,
  mapPremiumToIndex,
  mergeFilterStats,
} from "./big-bar-ema";
import {
  detectPdhPdlSweep,
  findSuperLevelConfluence,
  nearestPsychLevels,
} from "./key-levels";

export { mapPremiumToIndex, mergeFilterStats };

// Structurally compatible with `Mark` in src/main/browser/five-minute-patterns.ts
// so shared/ never imports from main/.
export type OrbProMark = {
  shape:
    | "rectangle"
    | "text"
    | "arrow_up"
    | "arrow_down"
    | "trend_line"
    | "path";
  points: { time: number; price: number }[];
  text: string;
  direction?: "bullish" | "bearish";
  color?: string;
  hideText?: boolean;
  fontSize?: number;
  dashed?: boolean;
  extendRight?: boolean;
  group?: "orb";
};

// ---------------------------------------------------------------------------
// 1. Config Schema & Presets
// ---------------------------------------------------------------------------

export const orbProConfigSchema = z
  .object({
    enabled: z.boolean().default(true),
    rangeMinutes: z.union([z.literal(15), z.literal(30)]).default(15),
    autoBacktest: z.boolean().default(true),
    showWeeklyOnChart: z.boolean().default(true),
    vwapConfirmation: z.enum(["off", "whenAvailable", "required"]).default("off"),
    levelSetups: z.array(z.enum(levelSetupNames)).default([]),
    enableBreakout: z.boolean().default(true),
    enableMomentum: z.boolean().default(true),
    enableRetest: z.boolean().default(true),
    enableReversal: z.boolean().default(true),
    // Band & timing
    bandFraction: z.number().min(0.02).max(0.25).default(0.05),
    retestWaitBars: z.number().int().min(1).max(12).default(4),
    // Candle confirmation
    requireStrongCandle: z.boolean().default(true),
    minBodyRatio: z.number().min(0.25).max(0.9).default(0.45),
    maxOppWickRatio: z.number().min(0.1).max(0.6).default(0.35),
    // Anti-fakeout & loss-reduction filters
    requireBreakoutMarginPct: z.number().min(0).max(0.005).default(0.00015),
    skipExhaustedBreakout: z.boolean().default(true),
    maxEntryAtr: z.number().min(1).max(6).default(2.6),
    skipExtendedFromOrb: z.boolean().default(true),
    maxChaseRangeMultiple: z.number().min(0.25).max(5).default(1.3),
    requireHtfTrend: z.boolean().default(false),
    requireReversalSweep: z.boolean().default(false),
    skipLateFirstTrade: z.boolean().default(false),
    // PDH/PDL Liquidity & Psychological Round-Number Levels
    showKeyLevels: z.boolean().default(true),
    enablePsychConfluence: z.boolean().default(true),
    enablePdhPdlSweep: z.boolean().default(false),
    requireSuperLevel: z.boolean().default(false),
    psychTolerancePct: z.number().min(0.0003).max(0.005).default(0.0008),
    disableFailedBreakoutRev: z.boolean().default(false),
    // Trend & indicator confirmations
    emaFastPeriod: z.number().int().min(3).max(50).default(9),
    emaSlowPeriod: z.number().int().min(5).max(100).default(15),
    emaTrendPeriod: z.number().int().min(20).max(200).default(50),
    requireEmaAlignment: z.boolean().default(true),
    requireEmaSlope: z.boolean().default(true),
    requireEmaTrend: z.boolean().default(false),
    atrPeriod: z.number().int().min(5).max(50).default(14),
    adxPeriod: z.number().int().min(5).max(50).default(14),
    minAdx: z.number().min(0).max(50).default(16),
    maxAdx: z.number().min(0).max(100).default(55),
    requireDiAlignment: z.boolean().default(true),
    supertrendPeriod: z.number().int().min(5).max(30).default(10),
    supertrendMultiplier: z.number().min(1).max(6).default(3),
    requireSupertrend: z.boolean().default(false),
    // Range width & opening gap filters
    minRangeAtr: z.number().min(0).max(5).default(0.8),
    maxRangeAtr: z.number().min(0.5).max(15).default(5.0),
    minRangePct: z.number().min(0).max(0.02).default(0.001),
    maxRangePct: z.number().min(0.002).max(0.05).default(0.012),
    requirePdhPdlConfluence: z.boolean().default(false),
    requireGapAlignment: z.boolean().default(false),
    skipGapExhaustion: z.boolean().default(true),
    maxGapPct: z.number().min(0.002).max(0.05).default(0.012),
    // Session & risk controls
    skipLunchChop: z.boolean().default(true),
    maxSignalsPerDay: z.number().int().min(1).max(10).default(3),
    sameDirectionCooldown: z.number().int().min(0).max(20).default(3),
    stopDayAfterLoss: z.boolean().default(true),
    stopDayAfterWin: z.boolean().default(false),
    minGrade: z.enum(["B", "A", "A+"]).default("A"),
    // SL / Target / Trade management
    slType: z.enum(["tight", "edge", "mid", "opposite"]).default("tight"),
    maxRiskPct: z.number().min(0.0005).max(0.02).default(0.0045),
    minLevelRewardRisk: z.number().min(0).max(5).default(1),
    confirmLevelNextCandle: z.boolean().default(true),
    rewardRatio: z.union([z.literal(1.5), z.literal(2), z.literal(3)]).default(2),
    trailAtR: z.number().min(0.5).max(1.5).default(1.0),
    trailingToBreakeven: z.boolean().default(true),
    partialBookAtOneR: z.boolean().default(false),
    alertsEnabled: z.boolean().default(true),
    // Option Scalping Mode (Delta-mapped fixed premium SL/TGT onto Spot chart)
    scalpMode: z.boolean().default(false),
    premiumSlPoints: z.number().min(2).max(100).default(10),
    premiumTargetPoints: z.number().min(4).max(200).default(20),
    optionDelta: z.number().min(0.2).max(0.95).default(0.5),
    lotSize: z.number().int().min(1).max(500).default(65),
    lots: z.number().int().min(1).max(50).default(1),
    roundTripFee: z.number().min(0).max(500).default(40),
  })
  .strict()
  .superRefine((cfg, ctx) => {
    if (cfg.emaFastPeriod >= cfg.emaSlowPeriod) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Fast EMA period must be less than Slow EMA period.",
        path: ["emaFastPeriod"],
      });
    }
    if (cfg.maxAdx > 0 && cfg.minAdx > cfg.maxAdx) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Min ADX cannot exceed Max ADX.",
        path: ["minAdx"],
      });
    }
    if (cfg.minRangeAtr > cfg.maxRangeAtr) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Min ORB ATR multiple cannot exceed Max ORB ATR multiple.",
        path: ["minRangeAtr"],
      });
    }
    if (cfg.minRangePct > cfg.maxRangePct) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Min ORB % cannot exceed Max ORB %.",
        path: ["minRangePct"],
      });
    }
  });

export type OrbProConfig = z.infer<typeof orbProConfigSchema>;

export const defaultOrbProConfig: OrbProConfig = orbProConfigSchema.parse({});

export type OrbProPreset =
  | "intraday"
  | "lowLoss"
  | "allConfirm"
  | "scalp"
  | "highWinRate"
  | "active"
  | "strict";

export const orbProPresets: Record<
  OrbProPreset,
  { label: string; description: string; patch: Partial<OrbProConfig> }
> = {
  intraday: {
    label: "5 Intraday Setups",
    description: "ORB low breakdowns, reclaim, mid-range rejection and PDL bounce with level-based stops and targets",
    patch: {
      enabled: true,
      rangeMinutes: 15,
      levelSetups: [...levelSetupNames],
      minLevelRewardRisk: 1,
      confirmLevelNextCandle: true,
      vwapConfirmation: "whenAvailable",
      enableBreakout: false,
      enableMomentum: false,
      enableRetest: false,
      enableReversal: false,
      enablePdhPdlSweep: false,
      showKeyLevels: true,
      scalpMode: false,
      requireStrongCandle: false,
      requireHtfTrend: false,
      requireEmaAlignment: false,
      requireEmaSlope: false,
      requireEmaTrend: false,
      requireDiAlignment: false,
      requireSupertrend: false,
      requireGapAlignment: false,
      requirePdhPdlConfluence: false,
      requireSuperLevel: false,
      minAdx: 0,
      maxAdx: 0,
      minGrade: "B",
      skipLateFirstTrade: false,
      skipLunchChop: false,
      maxSignalsPerDay: 5,
      stopDayAfterLoss: false,
      stopDayAfterWin: false,
      trailingToBreakeven: false,
      partialBookAtOneR: false,
    },
  },
  lowLoss: {
    label: "Low Loss (Anti-Fakeout)",
    description:
      "Lowest fakeout mode · Retest + Liquidity Sweep Reversal ONLY · 15m HTF + EMA 50 + ADX 18–45 + Grade A+ · No chasing · Trail BE @ 0.8R + 50% @ 1R · Max 2/day · Stop after 1 SL",
    patch: {
      levelSetups: [],
      scalpMode: false,
      enableBreakout: false,
      enableMomentum: false,
      enableRetest: true,
      enableReversal: true,
      requireStrongCandle: true,
      minBodyRatio: 0.55,
      maxOppWickRatio: 0.28,
      requireBreakoutMarginPct: 0.00025,
      skipExhaustedBreakout: true,
      maxEntryAtr: 2.2,
      skipExtendedFromOrb: true,
      maxChaseRangeMultiple: 1.0,
      requireHtfTrend: true,
      requireReversalSweep: true,
      skipLateFirstTrade: true,
      disableFailedBreakoutRev: true,
      enablePsychConfluence: true,
      enablePdhPdlSweep: false,
      showKeyLevels: true,
      requireEmaAlignment: true,
      requireEmaSlope: true,
      requireEmaTrend: true,
      requireDiAlignment: true,
      requireSupertrend: false,
      minAdx: 18,
      maxAdx: 45,
      skipLunchChop: true,
      skipGapExhaustion: true,
      minGrade: "A+",
      rewardRatio: 1.5,
      trailAtR: 0.8,
      slType: "tight",
      trailingToBreakeven: true,
      partialBookAtOneR: true,
      maxSignalsPerDay: 2,
      stopDayAfterLoss: true,
      stopDayAfterWin: false,
    },
  },
  allConfirm: {
    label: "All Confirm (Pro)",
    description:
      "Breakout + Retest + Momentum + Reversal · Strong candle + EMA 9/15 + ADX 16–55 + Range/Gap filter + Lunch skip · Grade A+ · 1:2 R:R",
    patch: {
      levelSetups: [],
      scalpMode: false,
      enableBreakout: true,
      enableMomentum: true,
      enableRetest: true,
      enableReversal: true,
      requireStrongCandle: true,
      requireEmaAlignment: true,
      requireEmaSlope: true,
      requireEmaTrend: false,
      requireDiAlignment: true,
      requireSupertrend: false,
      minAdx: 16,
      maxAdx: 55,
      skipLunchChop: true,
      skipGapExhaustion: true,
      minGrade: "A",
      rewardRatio: 2,
      slType: "tight",
      trailingToBreakeven: true,
      partialBookAtOneR: false,
      maxSignalsPerDay: 3,
      stopDayAfterLoss: true,
      stopDayAfterWin: false,
    },
  },
  scalp: {
    label: "Scalp (10/20 Prem)",
    description:
      "10 pt premium SL / 20 pt premium Target mapped via Delta (0.50Δ → 20 idx SL / 40 idx TGT) · All 15m ORB setups",
    patch: {
      levelSetups: [],
      scalpMode: true,
      premiumSlPoints: 10,
      premiumTargetPoints: 20,
      optionDelta: 0.5,
      enableBreakout: true,
      enableMomentum: true,
      enableRetest: true,
      enableReversal: true,
      requireStrongCandle: true,
      requireEmaAlignment: true,
      requireEmaSlope: true,
      requireDiAlignment: true,
      minAdx: 16,
      maxAdx: 55,
      skipLunchChop: true,
      minGrade: "A",
      rewardRatio: 2,
      trailingToBreakeven: true,
      partialBookAtOneR: false,
      maxSignalsPerDay: 3,
      stopDayAfterLoss: false,
      stopDayAfterWin: false,
    },
  },
  highWinRate: {
    label: "High Win-Rate (1R Book)",
    description:
      "Retest + Reversal focus · 50% book @ 1R + SL→BE · 1:1.5 R:R · 1 Best Trade/Day (stop after 1W/1L)",
    patch: {
      levelSetups: [],
      scalpMode: false,
      enableBreakout: false,
      enableMomentum: false,
      enableRetest: true,
      enableReversal: true,
      requireStrongCandle: true,
      requireEmaAlignment: true,
      requireEmaSlope: true,
      requireDiAlignment: true,
      minAdx: 16,
      maxAdx: 55,
      skipLunchChop: true,
      minGrade: "A",
      rewardRatio: 1.5,
      slType: "tight",
      trailingToBreakeven: true,
      partialBookAtOneR: true,
      maxSignalsPerDay: 1,
      stopDayAfterLoss: true,
      stopDayAfterWin: true,
    },
  },
  active: {
    label: "Active (More Trades)",
    description:
      "All setups · relaxed ADX/EMA filters · Grade B+ · max 4/day · 1:2 R:R",
    patch: {
      levelSetups: [],
      scalpMode: false,
      enableBreakout: true,
      enableMomentum: true,
      enableRetest: true,
      enableReversal: true,
      requireStrongCandle: true,
      minBodyRatio: 0.35,
      requireEmaAlignment: false,
      requireEmaSlope: false,
      requireEmaTrend: false,
      requireDiAlignment: false,
      requireSupertrend: false,
      minAdx: 0,
      maxAdx: 0,
      skipLunchChop: false,
      skipGapExhaustion: false,
      minGrade: "B",
      rewardRatio: 2,
      slType: "tight",
      trailingToBreakeven: true,
      partialBookAtOneR: false,
      maxSignalsPerDay: 4,
      stopDayAfterLoss: false,
      stopDayAfterWin: false,
    },
  },
  strict: {
    label: "Strict (Ultra Selective)",
    description:
      "EMA 9/15 + EMA 50 + Supertrend(10,3) + ADX 20–45 + Grade A+ only · Lunch skip · max 2/day",
    patch: {
      levelSetups: [],
      scalpMode: false,
      enableBreakout: true,
      enableMomentum: true,
      enableRetest: true,
      enableReversal: true,
      requireStrongCandle: true,
      minBodyRatio: 0.55,
      maxOppWickRatio: 0.3,
      requireEmaAlignment: true,
      requireEmaSlope: true,
      requireEmaTrend: true,
      requireDiAlignment: true,
      requireSupertrend: true,
      minAdx: 20,
      maxAdx: 45,
      skipLunchChop: true,
      skipGapExhaustion: true,
      minGrade: "A+",
      rewardRatio: 2,
      slType: "tight",
      trailingToBreakeven: true,
      partialBookAtOneR: false,
      maxSignalsPerDay: 2,
      stopDayAfterLoss: true,
      stopDayAfterWin: false,
    },
  },
};

// ---------------------------------------------------------------------------
// 2. Types
// ---------------------------------------------------------------------------

export type OrbProSetupKind = "Breakout" | "Retest" | "Momentum" | "Reversal" | LevelSetup;

function isReversalSetup(kind: OrbProSetupKind) {
  return (
    kind === "Reversal" ||
    kind === "ORB L Reclaim" ||
    kind === "Mid-Range Rejection" ||
    kind === "PDL Support Bounce"
  );
}

export type OrbProOutcome =
  | "target"
  | "stop"
  | "breakeven"
  | "expired"
  | "active"
  | "ambiguous"
  | "unavailable";

export type OrbProRangeInfo = {
  day: number;
  from: number;
  to: number;
  high: number;
  low: number;
  mid: number;
  width: number;
  widthPct: number;
  widthAtr?: number;
  band: number;
  pdh?: number;
  pdl?: number;
  pdc?: number;
  gapPct?: number;
  gapDir: "up" | "down" | "flat" | "unknown";
  status: "valid" | "narrow" | "wide" | "gap-exhausted";
  reason?: string;
};

export type OrbProSettlement = {
  outcome: OrbProOutcome;
  exitTime?: number;
  exitPrice?: number;
  points?: number;
  premiumPoints?: number;
  grossInr?: number;
  netInr?: number;
  rMultiple?: number;
  trailedToBreakeven: boolean;
  partialBooked?: boolean;
  trailTime?: number;
  trailEffectiveTime?: number;
};

export type OrbProSignal = {
  id: string;
  strategy: "15m ORB" | "15m ORB Reversal";
  setupKind: OrbProSetupKind;
  day: number;
  side: 1 | -1;
  rangeHigh: number;
  rangeLow: number;
  rangeMid: number;
  rangeWidth: number;
  entryBarTime: number;
  confirmed: number;
  entry: number;
  stop: number;
  target: number;
  slSource: "tight" | "edge" | "mid" | "opposite" | "premium" | "level";
  premiumSl?: number;
  premiumTarget?: number;
  optionDelta?: number;
  risk: number;
  riskPct: number;
  rewardRatio: number;
  vwap?: number;
  emaFast?: number;
  emaSlow?: number;
  emaTrend?: number;
  atr?: number;
  adx?: number;
  plusDI?: number;
  minusDI?: number;
  supertrendDir?: 1 | -1 | 0;
  gapDir: "up" | "down" | "flat" | "unknown";
  confluence: string[];
  highConviction: boolean;
  score: number;
  grade: "A+" | "A" | "B";
  tags: string[];
  settlement: OrbProSettlement;
};

export type OrbProWatch = {
  side: 1 | -1;
  from: number;
  to: number;
  firstHigh: number;
  firstLow: number;
  bandLow: number;
  bandHigh: number;
  extreme: number;
  status: "pending" | "confirmed" | "failed" | "expired";
  barsWaited: number;
};

export type OrbProSummary = {
  totalTrades: number;
  resolvedTrades: number;
  wins: number;
  losses: number;
  breakeven: number;
  active: number;
  winRate: number | null;
  totalPnl: number;
  maxDrawdown: number;
  profitFactor: number | null;
  avgR: number | null;
  highConvictionTrades: number;
  highConvictionWinRate: number | null;
  bySetup: Record<OrbProSetupKind, { trades: number; wins: number; pnl: number }>;
  scalpMode?: boolean;
  totalPremiumPoints?: number;
  totalGrossInr?: number;
  totalNetInr?: number;
  filterStats?: Record<string, number>;
};

export type OrbProSkippedSetup = {
  day: number;
  candleTime: number;
  setupKind: LevelSetup;
  reason: string;
};

export type OrbProResult = {
  ranges: OrbProRangeInfo[];
  watches: OrbProWatch[];
  signals: OrbProSignal[];
  vwapByTime: ReadonlyMap<number, number>;
  skippedSetups: OrbProSkippedSetup[];
  emaFast: number[];
  emaSlow: number[];
  emaTrend: number[];
  atr: number[];
  adx: number[];
  plusDI: number[];
  minusDI: number[];
  supertrendLine: number[];
  supertrendDir: (1 | -1 | 0)[];
  filterStats: Record<string, number>;
  filterStatsByDay: Record<number, Record<string, number>>;
  summary: OrbProSummary;
};

// ---------------------------------------------------------------------------
// 3. Helpers
// ---------------------------------------------------------------------------

const SESSION_LEN = 22500; // 09:15 to 15:30 IST
const LAST_ENTRY_OFFSET = 19800; // 14:45 IST
const LATE_FIRST_TRADE_OFFSET = 17100; // 14:00 IST
const LUNCH_START_OFFSET = 9000; // 11:45 IST
const LUNCH_END_OFFSET = 14400; // 13:15 IST
const EPS = 1e-9;

/**
 * Computes strictly completed 15m higher-timeframe trend direction per bar (zero lookahead).
 * Returns `1` (bullish), `-1` (bearish), or `0` (warmup).
 */
function calcHtfTrend(
  bars: readonly Candle[],
  step: number,
  fastPeriod = 5,
  slowPeriod = 10,
): (1 | -1 | 0)[] {
  const out = new Array<1 | -1 | 0>(bars.length).fill(0);
  const htfStep = 900; // 15m
  const completedCloses: number[] = [];
  let bucketStart = -1;
  let bucketClose = NaN;
  let currentTrend: 1 | -1 | 0 = 0;

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]!;
    const bBucket = Math.floor(b.time / htfStep) * htfStep;
    if (bucketStart !== -1 && bBucket !== bucketStart && Number.isFinite(bucketClose)) {
      completedCloses.push(bucketClose);
    }
    bucketStart = bBucket;
    bucketClose = b.close;

    const justCompleted = b.time + step === bBucket + htfStep;
    if (justCompleted) {
      completedCloses.push(b.close);
      bucketStart = -1;
      bucketClose = NaN;
    }

    if (completedCloses.length >= slowPeriod) {
      const f = calcEMA(completedCloses, fastPeriod).at(-1)!;
      const s = calcEMA(completedCloses, slowPeriod).at(-1)!;
      if (Number.isFinite(f) && Number.isFinite(s)) {
        currentTrend = f > s ? 1 : f < s ? -1 : 0;
      }
    }
    out[i] = currentTrend;
  }
  return out;
}

const GRADE_RANK: Record<"B" | "A" | "A+", number> = {
  B: 1,
  A: 2,
  "A+": 3,
};

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function formatIst(time: number) {
  return new Date((time + 19800) * 1000).toISOString().slice(11, 16);
}

function priorSessionLevels(
  bars: readonly Candle[],
  currentDay: number,
  beforeIndex: number,
): { pdh?: number; pdl?: number; pdc?: number } {
  let prevDay: number | undefined;
  let pdh: number | undefined;
  let pdl: number | undefined;
  let pdc: number | undefined;
  let pdcTime = -1;
  for (let j = beforeIndex - 1; j >= 0; j--) {
    const b = bars[j]!;
    const d = dayOpen(b.time);
    if (d >= currentDay) continue;
    if (prevDay === undefined) prevDay = d;
    if (d < prevDay) break;
    pdh = pdh === undefined ? b.high : Math.max(pdh, b.high);
    pdl = pdl === undefined ? b.low : Math.min(pdl, b.low);
    if (b.time > pdcTime) {
      pdcTime = b.time;
      pdc = b.close;
    }
  }
  return { pdh, pdl, pdc };
}

function checkCandleStrength(
  b: Candle,
  side: 1 | -1,
  config: OrbProConfig,
): { ok: boolean; bodyRatio: number; oppWickRatio: number } {
  const range = b.high - b.low;
  if (range <= 0) return { ok: false, bodyRatio: 0, oppWickRatio: 1 };
  const body = side * (b.close - b.open);
  const bodyRatio = body / range;
  const oppWick = side === 1 ? b.high - b.close : b.close - b.low;
  const oppWickRatio = oppWick / range;
  if (!config.requireStrongCandle) {
    return { ok: body > 0, bodyRatio, oppWickRatio };
  }
  const ok =
    body > 0 &&
    bodyRatio + EPS >= config.minBodyRatio &&
    oppWickRatio <= config.maxOppWickRatio + EPS;
  return { ok, bodyRatio, oppWickRatio };
}

function computeOrbScore(input: {
  emaAligned: boolean;
  slopeAligned: boolean;
  emaTrendAligned: boolean;
  supertrendAligned: boolean;
  diAligned: boolean;
  adxVal: number;
  adxRising: boolean;
  bodyRatio: number;
  setupKind: OrbProSetupKind;
  confluenceCount: number;
  gapAligned: boolean;
  optimalRange: boolean;
}): { score: number; grade: "A+" | "A" | "B" } {
  let score = 20;
  if (input.setupKind === "Retest" || isReversalSetup(input.setupKind)) score += 8;
  else if (input.setupKind === "Momentum") score += 6;
  if (input.emaAligned) score += 12;
  if (input.slopeAligned) score += 10;
  if (input.emaTrendAligned) score += 10;
  if (input.supertrendAligned) score += 8;
  if (input.diAligned) score += 6;
  if (Number.isFinite(input.adxVal) && input.adxVal >= 22) score += 8;
  else if (Number.isFinite(input.adxVal) && input.adxVal >= 16) score += 4;
  if (input.adxRising) score += 4;
  if (input.bodyRatio >= 0.65) score += 6;
  else if (input.bodyRatio >= 0.5) score += 3;
  if (input.confluenceCount > 0) score += 10;
  if (input.gapAligned) score += 5;
  if (input.optimalRange) score += 5;
  const clamped = Math.min(100, Math.round(score));
  const grade = clamped >= 78 ? "A+" : clamped >= 62 ? "A" : "B";
  return { score: clamped, grade };
}

function applyScalpPnl(
  settled: OrbProSettlement,
  config: OrbProConfig,
): OrbProSettlement {
  if (!config.scalpMode || settled.points === undefined) return settled;
  const delta = Math.max(0.2, Math.min(0.95, config.optionDelta));
  const premPts = round2(settled.points * delta);
  const qty = config.lotSize * config.lots;
  const grossInr = round2(premPts * qty);
  const netInr = round2(grossInr - config.roundTripFee);
  return {
    ...settled,
    premiumPoints: premPts,
    grossInr,
    netInr,
  };
}

// ---------------------------------------------------------------------------
// 4. Summary & Log Formatting
// ---------------------------------------------------------------------------

export function summarizeOrbProBacktest(
  signals: readonly OrbProSignal[],
  filterStats?: Record<string, number>,
): OrbProSummary {
  const resolved = signals.filter((s) => s.settlement.points !== undefined);
  let wins = 0;
  let losses = 0;
  let breakeven = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let equity = 0;
  let peak = 0;
  let maxDrawdown = 0;
  let totalR = 0;

  const bySetup: OrbProSummary["bySetup"] = {
    Breakout: { trades: 0, wins: 0, pnl: 0 },
    Retest: { trades: 0, wins: 0, pnl: 0 },
    Momentum: { trades: 0, wins: 0, pnl: 0 },
    Reversal: { trades: 0, wins: 0, pnl: 0 },
    "1st ORB L Breakdown": { trades: 0, wins: 0, pnl: 0 },
    "ORB L Reclaim": { trades: 0, wins: 0, pnl: 0 },
    "Mid-Range Rejection": { trades: 0, wins: 0, pnl: 0 },
    "2nd ORB L Breakdown": { trades: 0, wins: 0, pnl: 0 },
    "PDL Support Bounce": { trades: 0, wins: 0, pnl: 0 },
  };

  for (const s of signals) {
    bySetup[s.setupKind].trades++;
  }

  for (const s of resolved) {
    const pts = s.settlement.points!;
    equity += pts;
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDrawdown) maxDrawdown = dd;
    bySetup[s.setupKind].pnl = round2(bySetup[s.setupKind].pnl + pts);
    if (pts > 0) {
      wins++;
      bySetup[s.setupKind].wins++;
      grossProfit += pts;
    } else if (pts < 0) {
      losses++;
      grossLoss += Math.abs(pts);
    } else {
      breakeven++;
    }
    totalR += s.settlement.rMultiple ?? 0;
  }

  const hc = resolved.filter((s) => s.highConviction);
  const hcWins = hc.filter((s) => s.settlement.points! > 0).length;
  const scalpRows = resolved.filter(
    (s) => s.settlement.premiumPoints !== undefined,
  );
  const totalPremiumPoints = scalpRows.length
    ? round2(scalpRows.reduce((acc, s) => acc + s.settlement.premiumPoints!, 0))
    : undefined;
  const totalGrossInr = scalpRows.length
    ? round2(scalpRows.reduce((acc, s) => acc + (s.settlement.grossInr ?? 0), 0))
    : undefined;
  const totalNetInr = scalpRows.length
    ? round2(scalpRows.reduce((acc, s) => acc + (s.settlement.netInr ?? 0), 0))
    : undefined;

  return {
    totalTrades: signals.length,
    resolvedTrades: resolved.length,
    wins,
    losses,
    breakeven,
    active: signals.filter((s) => s.settlement.outcome === "active").length,
    winRate: resolved.length ? round2((wins / resolved.length) * 100) : null,
    totalPnl: round2(equity),
    maxDrawdown: round2(maxDrawdown),
    profitFactor: grossLoss > 0 ? round2(grossProfit / grossLoss) : null,
    avgR: resolved.length ? round2(totalR / resolved.length) : null,
    highConvictionTrades: hc.length,
    highConvictionWinRate: hc.length
      ? round2((hcWins / hc.length) * 100)
      : null,
    bySetup,
    ...(scalpRows.length
      ? {
          scalpMode: true,
          totalPremiumPoints,
          totalGrossInr,
          totalNetInr,
        }
      : {}),
    ...(filterStats ? { filterStats } : {}),
  };
}

export function formatOrbProLog(s: OrbProSignal): string {
  const dir = s.side === 1 ? "BUY" : "SELL";
  const exit =
    s.settlement.outcome === "active"
      ? s.settlement.trailedToBreakeven
        ? "ACTIVE (SL→BE)"
        : "ACTIVE"
      : `${s.settlement.outcome.toUpperCase()} (${s.settlement.points !== undefined && s.settlement.points >= 0 ? "+" : ""}${s.settlement.points?.toFixed(2) ?? "—"})`;
  return `${formatIst(s.confirmed)} IST · ORB ${s.setupKind.toUpperCase()} ${dir} ${s.entry.toFixed(2)} · SL ${s.stop.toFixed(2)} (${s.slSource}) · TGT ${s.target.toFixed(2)} · 1:${s.rewardRatio}${s.adx !== undefined ? ` · ADX ${s.adx.toFixed(0)}` : ""} · ${s.grade}${s.highConviction ? " ★HC" : ""} · ${exit}`;
}

// ---------------------------------------------------------------------------
// 5. Chronological Zero-Lookahead Strategy Engine
// ---------------------------------------------------------------------------

/**
 * Advanced 15m (or 30m) ORB Pro engine.
 * - Zero lookahead: evaluates every closed bar strictly in chronological order.
 *   Active trades are settled bar-by-bar so future exits NEVER block earlier entries.
 * - Supports both 1m (`step = 60`) and 5m (`step = 300`) closed candles.
 * - Shares trade management across classic ORB and level-based intraday setups.
 */
export function runOrbProStrategy(
  rawBars: readonly Candle[],
  step = 300,
  inputConfig: Partial<OrbProConfig> = {},
): OrbProResult {
  const config = orbProConfigSchema.parse({
    ...defaultOrbProConfig,
    ...inputConfig,
  });
  const bars = [...rawBars].sort((a, b) => a.time - b.time);
  const closes = bars.map((b) => b.close);
  const emaFast = calcEMA(closes, config.emaFastPeriod);
  const emaSlow = calcEMA(closes, config.emaSlowPeriod);
  const emaTrend = calcEMA(closes, config.emaTrendPeriod);
  const atr = calcATR(bars, config.atrPeriod);
  const { adx, plusDI, minusDI } = calcADX(bars, config.adxPeriod);
  const { line: supertrendLine, direction: supertrendDir } = calcSupertrend(
    bars,
    config.supertrendPeriod,
    config.supertrendMultiplier,
  );
  const htfTrend = calcHtfTrend(bars, step);

  const ranges: OrbProRangeInfo[] = [];
  const watches: OrbProWatch[] = [];
  const signals: OrbProSignal[] = [];
  const vwapByTime = new Map<number, number>();
  const skippedSetups: OrbProSkippedSetup[] = [];
  const filterStats: Record<string, number> = {};
  const filterStatsByDay: Record<number, Record<string, number>> = {};
  let currentDay = -1;
  const bump = (key: string) => {
    filterStats[key] = (filterStats[key] ?? 0) + 1;
    if (currentDay >= 0) {
      const bucket = (filterStatsByDay[currentDay] ??= {});
      bucket[key] = (bucket[key] ?? 0) + 1;
    }
  };

  if (step !== 60 && step !== 300) {
    return {
      ranges,
      watches,
      signals,
      vwapByTime,
      skippedSetups,
      emaFast,
      emaSlow,
      emaTrend,
      atr,
      adx,
      plusDI,
      minusDI,
      supertrendLine,
      supertrendDir,
      filterStats,
      filterStatsByDay,
      summary: summarizeOrbProBacktest(signals, filterStats),
    };
  }

  if (config.vwapConfirmation !== "off") {
    const volumeStats = sessionVolumeStats();
    let contiguous = false;
    let previousTime: number | undefined;
    for (const bar of bars) {
      contiguous = bar.time === dayOpen(bar.time) ||
        (contiguous && previousTime !== undefined && bar.time === previousTime + step);
      previousTime = bar.time;
      const { vwap } = volumeStats(bar);
      if (contiguous && Number.isFinite(vwap)) vwapByTime.set(bar.time, vwap);
    }
  }

  const rangeDuration = config.rangeMinutes * 60;
  const expectedRangeBars = rangeDuration / step;

  // Group bars by IST session day open
  const sessionStartIndex = new Map<number, number>();
  for (let i = 0; i < bars.length; i++) {
    const d = dayOpen(bars[i]!.time);
    if (!sessionStartIndex.has(d)) sessionStartIndex.set(d, i);
  }

  let rangeInfo: OrbProRangeInfo | undefined;
  let rangeReady = false;
  let levelTracker: OrbLevelTracker | undefined;
  let previousLevel: ReturnType<OrbLevelTracker["next"]>;
  const tradedLevels = new Set<LevelSetup>();
  let daySignalCount = 0;
  let dayHadLoss = false;
  let dayHadWin = false;
  let watch: OrbProWatch | undefined;
  const lastSignalIndexBySide: Record<1 | -1, number> = { 1: -999, [-1]: -999 };
  const armedBreak: Record<1 | -1, boolean> = { 1: true, [-1]: true };
  const armedRev: Record<1 | -1, boolean> = { 1: true, [-1]: true };
  let activeTrade:
    | {
        signal: OrbProSignal;
        activeStop: number;
        trailedToBreakeven: boolean;
        partialBooked: boolean;
        trailTime?: number;
      }
    | undefined;

  const finalizeTrade = (
    outcome: OrbProOutcome,
    exitTime: number,
    exitPrice?: number,
    points?: number,
  ) => {
    if (!activeTrade) return;
    const { signal, trailedToBreakeven, partialBooked, trailTime } = activeTrade;
    const settled: OrbProSettlement = applyScalpPnl(
      {
        outcome,
        exitTime,
        ...(exitPrice !== undefined ? { exitPrice: round2(exitPrice) } : {}),
        ...(points !== undefined
          ? {
              points: round2(points),
              rMultiple: round2(points / signal.risk),
            }
          : {}),
        trailedToBreakeven,
        partialBooked,
        trailTime,
        ...(trailTime === undefined ? {} : { trailEffectiveTime: trailTime + step }),
      },
      config,
    );
    signal.settlement = settled;
    if (outcome === "stop") dayHadLoss = true;
    if (points !== undefined && points > 0) dayHadWin = true;
    activeTrade = undefined;
  };

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]!;
    const day = dayOpen(b.time);
    const sessionEnd = day + SESSION_LEN;
    const previous = bars[i - 1];
    if (activeTrade && previous && b.time !== previous.time + step) {
      finalizeTrade("unavailable", previous.time);
    }

    if (day !== currentDay) {
      // Complete sessions settle at the close. Any interrupted trade was marked above.
      watch = undefined;
      currentDay = day;
      rangeInfo = undefined;
      rangeReady = false;
      levelTracker = config.levelSetups.length ? new OrbLevelTracker() : undefined;
      tradedLevels.clear();
      previousLevel = undefined;
      daySignalCount = 0;
      dayHadLoss = false;
      dayHadWin = false;
      lastSignalIndexBySide[1] = -999;
      lastSignalIndexBySide[-1] = -999;
      armedBreak[1] = true;
      armedBreak[-1] = true;
      armedRev[1] = true;
      armedRev[-1] = true;
    }

    // -----------------------------------------------------------------------
    // Step A: Settle currently open trade strictly on THIS bar `b` (zero lookahead)
    // -----------------------------------------------------------------------
    if (activeTrade && b.time >= activeTrade.signal.confirmed) {
      const { signal, activeStop, partialBooked } = activeTrade;
      const realized = (exitPrice: number) => {
        const raw = signal.side * (exitPrice - signal.entry);
        return partialBooked ? 0.5 * signal.risk + 0.5 * raw : raw;
      };
      const hitStop =
        signal.side === 1 ? b.low <= activeStop : b.high >= activeStop;
      const hitTarget =
        signal.side === 1 ? b.high >= signal.target : b.low <= signal.target;

      if (signal.side * (b.open - activeStop) <= 0) {
        const pts = realized(b.open);
        const out: OrbProOutcome =
          activeTrade.trailedToBreakeven &&
          Math.abs(signal.side * (b.open - signal.entry)) < 0.05
            ? "breakeven"
            : partialBooked && pts > 0
              ? "breakeven"
              : "stop";
        finalizeTrade(out, b.time, b.open, pts);
      } else if (signal.side * (b.open - signal.target) >= 0) {
        finalizeTrade("target", b.time, b.open, realized(b.open));
      } else if (hitStop && hitTarget) {
        finalizeTrade("ambiguous", b.time);
      } else if (hitStop) {
        const out: OrbProOutcome = activeTrade.trailedToBreakeven
          ? "breakeven"
          : "stop";
        finalizeTrade(out, b.time, activeStop, realized(activeStop));
      } else if (hitTarget) {
        finalizeTrade("target", b.time, signal.target, realized(signal.target));
      } else {
        // Check trailAtR move to trail SL → BE / optional 1R partial book
        const trailTriggerPrice =
          signal.entry + signal.side * signal.risk * config.trailAtR;
        const oneRPrice = signal.entry + signal.side * signal.risk;
        if (config.trailingToBreakeven && !activeTrade.trailedToBreakeven) {
          const hitTrail =
            signal.side === 1
              ? b.high >= trailTriggerPrice
              : b.low <= trailTriggerPrice;
          if (hitTrail) {
            activeTrade.activeStop = signal.entry;
            activeTrade.trailedToBreakeven = true;
            activeTrade.trailTime = b.time;
          }
        }
        if (config.partialBookAtOneR && !activeTrade.partialBooked) {
          const hitOneR =
            signal.side === 1 ? b.high >= oneRPrice : b.low <= oneRPrice;
          if (hitOneR) {
            activeTrade.activeStop = signal.entry;
            activeTrade.trailedToBreakeven = true;
            activeTrade.partialBooked = true;
            activeTrade.trailTime ??= b.time;
          }
        }
        if (activeTrade.trailTime !== undefined) {
          signal.settlement = {
            outcome: "active",
            trailedToBreakeven: true,
            partialBooked: activeTrade.partialBooked,
            trailTime: activeTrade.trailTime,
            trailEffectiveTime: activeTrade.trailTime + step,
          };
        }
        // EOD exit on final session candle
        if (b.time + step >= sessionEnd) {
          finalizeTrade("expired", b.time, b.close, realized(b.close));
        }
      }
    }

    // -----------------------------------------------------------------------
    // Step B: Build Opening Range strictly from completed range bars
    // -----------------------------------------------------------------------
    if (!rangeReady) {
      if (b.time + step < day + rangeDuration) continue;
      if (b.time + step > day + rangeDuration) continue; // missed opening bar
      const startIdx = sessionStartIndex.get(day)!;
      const rangeBars: Candle[] = [];
      for (let j = startIdx; j <= i; j++) {
        const rb = bars[j]!;
        if (rb.time >= day && rb.time < day + rangeDuration) rangeBars.push(rb);
      }
      const contiguous =
        rangeBars.length === expectedRangeBars &&
        rangeBars.every((rb, idx) => rb.time === day + idx * step);
      if (!contiguous) continue;

      const high = Math.max(...rangeBars.map((rb) => rb.high));
      const low = Math.min(...rangeBars.map((rb) => rb.low));
      const width = round2(high - low);
      const mid = round2((high + low) / 2);
      const widthPct = mid > 0 ? width / mid : 0;
      const atrNow = atr[i];
      const widthAtr =
        Number.isFinite(atrNow) && atrNow! > 0 ? width / atrNow! : undefined;
      const band = Math.max(width * config.bandFraction, 0.01);
      const { pdh, pdl, pdc } = priorSessionLevels(bars, day, startIdx);
      const firstOpen = rangeBars[0]!.open;
      const gapPct =
        pdc !== undefined && pdc > 0 ? (firstOpen - pdc) / pdc : undefined;
      const gapDir: OrbProRangeInfo["gapDir"] =
        gapPct === undefined
          ? "unknown"
          : gapPct > 0.001
            ? "up"
            : gapPct < -0.001
              ? "down"
              : "flat";

      let status: OrbProRangeInfo["status"] = "valid";
      let reason: string | undefined;
      if (width <= 0) {
        status = "narrow";
        reason = "Opening range width is zero";
      } else if (
        config.skipGapExhaustion &&
        gapPct !== undefined &&
        Math.abs(gapPct) > config.maxGapPct
      ) {
        status = "gap-exhausted";
        reason = `Huge opening gap (${(gapPct * 100).toFixed(2)}% > ${(config.maxGapPct * 100).toFixed(2)}%)`;
        bump("gapExhausted");
      } else if (
        widthPct < config.minRangePct ||
        (widthAtr !== undefined && widthAtr < config.minRangeAtr)
      ) {
        status = "narrow";
        reason = `ORB too narrow (${(widthPct * 100).toFixed(2)}%${widthAtr !== undefined ? ` / ${widthAtr.toFixed(2)}× ATR` : ""})`;
        bump("rangeTooNarrow");
      } else if (
        widthPct > config.maxRangePct ||
        (widthAtr !== undefined && widthAtr > config.maxRangeAtr)
      ) {
        status = "wide";
        reason = `ORB too wide (${(widthPct * 100).toFixed(2)}%${widthAtr !== undefined ? ` / ${widthAtr.toFixed(2)}× ATR` : ""})`;
        bump("rangeTooWide");
      }

      rangeInfo = {
        day,
        from: day,
        to: day + rangeDuration,
        high,
        low,
        mid,
        width,
        widthPct,
        widthAtr,
        band,
        pdh,
        pdl,
        pdc,
        gapPct,
        gapDir,
        status,
        reason,
      };
      ranges.push(rangeInfo);
      rangeReady = true;
      continue;
    }

    // -----------------------------------------------------------------------
    // Step C: Evaluate entries strictly after opening range completes
    // -----------------------------------------------------------------------
    if (!rangeInfo || rangeInfo.status !== "valid") continue;
    if (i === 0) continue;
    const prev = bars[i - 1]!;
    if (dayOpen(prev.time) !== day || prev.time + step !== b.time) {
      // Missing bars make the first breakdown and swing extremes uncertain.
      levelTracker = undefined;
      previousLevel = undefined;
      if (watch) {
        watch.status = "expired";
        watch = undefined;
      }
      continue;
    }

    const { high, low, mid, width, band, pdh, pdl, gapDir, widthAtr } = rangeInfo;

    // Re-arm breakout and reversal sides only after price returns inside/mid
    if (prev.close <= high - band) armedBreak[1] = true;
    if (prev.close >= low + band) armedBreak[-1] = true;
    if (prev.close >= mid) armedRev[1] = true;
    if (prev.close <= mid) armedRev[-1] = true;

    const withinWindow = b.time + step <= day + LAST_ENTRY_OFFSET;
    const inLunch =
      config.skipLunchChop &&
      b.time >= day + LUNCH_START_OFFSET &&
      b.time < day + LUNCH_END_OFFSET;

    // Update pending watch even if we can't enter right now
    let failedWatchJustClosed: OrbProWatch | undefined;
    let retestCandidate: { side: 1 | -1; watch: OrbProWatch } | undefined;
    let momentumCandidate: { side: 1 | -1; watch: OrbProWatch } | undefined;

    if (watch) {
      watch.to = b.time;
      watch.barsWaited++;
      const edge = watch.side === 1 ? high : low;
      const wick = watch.side === 1 ? b.low : b.high;
      watch.extreme =
        watch.side === 1
          ? Math.max(watch.extreme, b.high)
          : Math.min(watch.extreme, b.low);

      if (watch.side * (b.close - edge) <= 0) {
        watch.status = "failed";
        failedWatchJustClosed = watch;
        watch = undefined;
      } else {
        const touchedBand = wick >= watch.bandLow && wick <= watch.bandHigh;
        const clearedFirst =
          watch.side === 1
            ? b.close > watch.firstHigh
            : b.close < watch.firstLow;
        const awayFromBand = watch.side * (wick - edge) > band;

        if (
          config.enableRetest &&
          touchedBand &&
          watch.side * (b.close - edge) > band
        ) {
          retestCandidate = { side: watch.side, watch };
        } else if (
          config.enableMomentum &&
          awayFromBand &&
          clearedFirst &&
          watch.side * (b.close - prev.close) >= band
        ) {
          momentumCandidate = { side: watch.side, watch };
        } else if (watch.barsWaited >= config.retestWaitBars) {
          watch.status = "expired";
          watch = undefined;
        }
      }
    }

    // Helper: check indicators & grade for a candidate entry
    const evaluateCandidate = (
      setupKind: OrbProSetupKind,
      side: 1 | -1,
      stopCandidate: number,
      slLabel: OrbProSignal["slSource"],
      levelTarget?: number,
      onReject?: (reason: string) => void,
    ): boolean => {
      const reject = (reason: string) => {
        bump(reason);
        onReject?.(reason);
        return false;
      };
      if (!withinWindow) {
        return reject("window");
      }
      if (inLunch) {
        return reject("lunch");
      }
      if (
        config.skipLateFirstTrade &&
        daySignalCount === 0 &&
        b.time >= day + LATE_FIRST_TRADE_OFFSET
      ) {
        return reject("lateFirstTrade");
      }
      if (daySignalCount >= config.maxSignalsPerDay) {
        return reject("dailyLimit");
      }
      if (config.stopDayAfterLoss && dayHadLoss) {
        return reject("stopAfterLoss");
      }
      if (config.stopDayAfterWin && dayHadWin) {
        return reject("stopAfterWin");
      }
      if (activeTrade) {
        return reject("activeTrade");
      }
      if (i - lastSignalIndexBySide[side] < config.sameDirectionCooldown) {
        return reject("cooldown");
      }

      const strength = checkCandleStrength(b, side, config);
      if (!strength.ok) {
        return reject("weakCandle");
      }

      const vwap = vwapByTime.get(b.time);
      if (vwap === undefined && config.vwapConfirmation === "required") {
        return reject("vwapUnavailable");
      }
      if (vwap !== undefined && side * (b.close - vwap) <= EPS) {
        return reject("vwapMismatch");
      }

      const isReversal = isReversalSetup(setupKind);
      const a = atr[i]!;

      // Anti-fakeout: decisive close margin beyond ORB edge (skip tiny pokes)
      if (!isReversal && config.requireBreakoutMarginPct > 0) {
        const edge = side === 1 ? high : low;
        const margin = Math.max(0.01, b.close * config.requireBreakoutMarginPct);
        if (side * (b.close - edge) < margin) {
          return reject("weakBreakMargin");
        }
      }

      // Anti-fakeout: skip giant exhaustion entry candles
      if (
        config.skipExhaustedBreakout &&
        !isReversal &&
        Number.isFinite(a) &&
        a > 0 &&
        b.high - b.low > config.maxEntryAtr * a
      ) {
        return reject("exhaustedCandle");
      }

      // Anti-fakeout: stop chasing price far outside ORB range
      if (config.skipExtendedFromOrb && !isReversal && width > 0) {
        const edge = side === 1 ? high : low;
        if (side * (b.close - edge) > config.maxChaseRangeMultiple * width) {
          return reject("chasingRange");
        }
      }

      // Higher-timeframe 15m trend alignment (zero lookahead)
      if (config.requireHtfTrend && !isReversal) {
        const htf = htfTrend[i] ?? 0;
        if (htf === 0) {
          return reject("warmup");
        }
        if (htf !== side) {
          return reject("htfTrend");
        }
      }

      const f = emaFast[i]!;
      const s = emaSlow[i]!;
      const fPrev = emaFast[i - 1]!;
      const sPrev = emaSlow[i - 1]!;
      const t = emaTrend[i]!;
      const adxVal = adx[i]!;
      const prevAdx = adx[i - 1]!;
      const pdi = plusDI[i]!;
      const mdi = minusDI[i]!;
      const st = supertrendDir[i] ?? 0;
      const emaReady = Number.isFinite(f) && Number.isFinite(s);
      const emaAligned =
        emaReady &&
        (isReversal
          ? side === 1
            ? b.close > f
            : b.close < f
          : side === 1
            ? f > s && b.close > f && b.close > s
            : f < s && b.close < f && b.close < s);
      const slopeAligned =
        Number.isFinite(fPrev) &&
        Number.isFinite(sPrev) &&
        (isReversal
          ? side === 1
            ? f >= fPrev
            : f <= fPrev
          : side === 1
            ? f > fPrev && s >= sPrev
            : f < fPrev && s <= sPrev);

      if (config.requireEmaAlignment) {
        if (!emaReady) {
          return reject("warmup");
        }
        if (!emaAligned) {
          return reject("emaMismatch");
        }
      }
      if (config.requireEmaSlope && !slopeAligned) {
        return reject("slope");
      }

      const emaTrendAligned =
        Number.isFinite(t) && (side === 1 ? b.close > t : b.close < t);
      if (config.requireEmaTrend && !isReversal) {
        if (!Number.isFinite(t)) {
          return reject("warmup");
        }
        if (!emaTrendAligned) {
          return reject("emaTrend");
        }
      }

      if (config.minAdx > 0 && !isReversal) {
        if (!Number.isFinite(adxVal)) {
          return reject("warmup");
        }
        if (adxVal < config.minAdx) {
          return reject("adx");
        }
      }
      if (
        config.maxAdx > 0 &&
        !isReversal &&
        Number.isFinite(adxVal) &&
        adxVal > config.maxAdx
      ) {
        return reject("adxExhausted");
      }

      const diAligned =
        Number.isFinite(pdi) &&
        Number.isFinite(mdi) &&
        (side === 1 ? pdi > mdi : mdi > pdi);
      if (config.requireDiAlignment && !isReversal) {
        if (!Number.isFinite(pdi) || !Number.isFinite(mdi)) {
          return reject("warmup");
        }
        if (!diAligned) {
          return reject("di");
        }
      }

      const supertrendAligned = st === side;
      if (config.requireSupertrend && !isReversal) {
        if (st === 0) {
          return reject("warmup");
        }
        if (!supertrendAligned) {
          return reject("supertrend");
        }
      }

      // PDH/PDL + Psychological Round-Number (★SUPER) confluence & gap alignment
      const superMatch = findSuperLevelConfluence({
        price: b.close,
        side,
        rangeHigh: high,
        rangeLow: low,
        pdh,
        pdl,
        tolerancePts: Math.max(2, b.close * config.psychTolerancePct),
        barHigh: b.high,
        barLow: b.low,
        isReversal,
        includePsych: config.enablePsychConfluence,
      });
      const confluence = superMatch.confluence;
      if (config.requirePdhPdlConfluence && !superMatch.nearPdh && !superMatch.nearPdl && !confluence.some((c) => c.includes("PDH") || c.includes("PDL"))) {
        return reject("pdhPdl");
      }
      if (config.requireSuperLevel && !superMatch.isSuperLevel) {
        return reject("notSuperLevel");
      }

      const gapAligned =
        gapDir === "flat" ||
        (side === 1 && gapDir === "up") ||
        (side === -1 && gapDir === "down");
      if (config.requireGapAlignment && !isReversal && !gapAligned) {
        return reject("gapMismatch");
      }

      const optimalRange =
        widthAtr === undefined || (widthAtr >= 1.2 && widthAtr <= 3.5);
      const baseScored = computeOrbScore({
        emaAligned,
        slopeAligned,
        emaTrendAligned,
        supertrendAligned,
        diAligned,
        adxVal,
        adxRising:
          Number.isFinite(adxVal) && Number.isFinite(prevAdx) && adxVal >= prevAdx,
        bodyRatio: strength.bodyRatio,
        setupKind,
        confluenceCount: confluence.length,
        gapAligned,
        optimalRange,
      });
      const score = Math.min(100, baseScored.score + superMatch.scoreBoost);
      const grade: "A+" | "A" | "B" =
        score >= 78 ? "A+" : score >= 62 ? "A" : "B";

      if (GRADE_RANK[grade] < GRADE_RANK[config.minGrade]) {
        return reject("grade");
      }

      // Calculate SL / Target / Risk
      const entry = round2(b.close);
      let stop = stopCandidate;
      let slSource: OrbProSignal["slSource"] = slLabel;
      let target = NaN;
      let risk = NaN;
      let rewardRatio: number = config.rewardRatio;
      let premiumSl: number | undefined;
      let premiumTarget: number | undefined;
      let optionDelta: number | undefined;

      if (config.scalpMode) {
        const mapped = mapPremiumToIndex(
          config.premiumSlPoints,
          config.premiumTargetPoints,
          config.optionDelta,
        );
        stop = round2(entry - side * mapped.spotSlPoints);
        target = round2(entry + side * mapped.spotTargetPoints);
        risk = round2(mapped.spotSlPoints);
        rewardRatio = mapped.rewardRatio;
        slSource = "premium";
        premiumSl = config.premiumSlPoints;
        premiumTarget = config.premiumTargetPoints;
        optionDelta = mapped.delta;
      } else {
        const slType = slLabel === "level" ? "level" : config.slType;
        if (slType === "opposite") {
          stop = side === 1 ? low : high;
          slSource = "opposite";
        } else if (slType === "mid") {
          stop = mid;
          slSource = "mid";
        } else if (slType === "edge") {
          stop = isReversal
            ? side === 1
              ? Math.min(b.low, low) - width * 0.02
              : Math.max(b.high, high) + width * 0.02
            : side === 1
              ? high - band
              : low + band;
          slSource = "edge";
        }
        stop = round2(stop);
        if (!Number.isFinite(stop) || stop <= 0 || side * (entry - stop) <= 0) {
          return reject("riskCap");
        }
        risk = round2(Math.abs(entry - stop));
        if (risk / entry > config.maxRiskPct) {
          return reject("riskCap");
        }
        target = round2(levelTarget ?? (entry + side * risk * config.rewardRatio));
        if (levelTarget !== undefined) {
          const reward = side * (target - entry);
          if (reward <= 0) return reject("invalidTarget");
          const actualRewardRisk = reward / risk;
          if (actualRewardRisk + EPS < config.minLevelRewardRisk)
            return reject("lowLevelRewardRisk");
          rewardRatio = round2(actualRewardRisk);
        }
      }

      if (!Number.isFinite(target) || target <= 0 || risk <= 0) {
        return reject("riskCap");
      }

      const tags: string[] = [setupKind.toUpperCase()];
      if (levelTarget !== undefined && config.confirmLevelNextCandle) tags.push("Next candle confirmed");
      if (vwap !== undefined) tags.push(`VWAP ${round2(vwap)}`);
      else if (config.vwapConfirmation === "whenAvailable") tags.push("VWAP unavailable");
      if (config.scalpMode) {
        tags.push(`SCALP ${config.premiumSlPoints}/${config.premiumTargetPoints}p`);
      }
      if (confluence.length) tags.push(`HC:${confluence.join("/")}`);
      if (Number.isFinite(adxVal) && adxVal >= 22) tags.push(`ADX ${adxVal.toFixed(0)}`);
      tags.push(grade);

      const signal: OrbProSignal = {
        id: `orb-pro-${setupKind.toLowerCase().replaceAll(" ", "-")}-${b.time + step}`,
        strategy: isReversal ? "15m ORB Reversal" : "15m ORB",
        setupKind,
        day,
        side,
        rangeHigh: high,
        rangeLow: low,
        rangeMid: mid,
        rangeWidth: width,
        entryBarTime: b.time,
        confirmed: b.time + step,
        entry,
        stop,
        target,
        slSource,
        ...(premiumSl !== undefined ? { premiumSl } : {}),
        ...(premiumTarget !== undefined ? { premiumTarget } : {}),
        ...(optionDelta !== undefined ? { optionDelta } : {}),
        risk,
        riskPct: risk / entry,
        rewardRatio,
        ...(vwap !== undefined ? { vwap: round2(vwap) } : {}),
        ...(Number.isFinite(f) ? { emaFast: round2(f) } : {}),
        ...(Number.isFinite(s) ? { emaSlow: round2(s) } : {}),
        ...(Number.isFinite(t) ? { emaTrend: round2(t) } : {}),
        ...(Number.isFinite(a) ? { atr: round2(a) } : {}),
        ...(Number.isFinite(adxVal) ? { adx: round2(adxVal) } : {}),
        ...(Number.isFinite(pdi) ? { plusDI: round2(pdi) } : {}),
        ...(Number.isFinite(mdi) ? { minusDI: round2(mdi) } : {}),
        supertrendDir: st,
        gapDir,
        confluence,
        highConviction: confluence.length > 0,
        score,
        grade,
        tags,
        settlement: { outcome: "active", trailedToBreakeven: false },
      };

      signals.push(signal);
      daySignalCount++;
      lastSignalIndexBySide[side] = i;
      if (isReversal) armedRev[side] = false;
      else armedBreak[side] = false;
      activeTrade = {
        signal,
        activeStop: stop,
        trailedToBreakeven: false,
        partialBooked: false,
      };
      return true;
    };

    // Specific level setups take precedence over generic signals on the same close.
    const evaluateLevel = (setup: NonNullable<ReturnType<OrbLevelTracker["next"]>>) => {
      const record = (reason: string) => skippedSetups.push({
        day, candleTime: b.time, setupKind: setup.kind, reason,
      });
      if (tradedLevels.has(setup.kind)) {
        record("alreadyTraded");
        return false;
      }
      if (setup.target === undefined || setup.side * (setup.target - b.close) <= 0) {
        record(setup.target === undefined ? "pdlUnavailable" : "targetAlreadyPassed");
        return false;
      }
      return evaluateCandidate(setup.kind, setup.side, setup.stop, "level", setup.target, record);
    };
    const detected = levelTracker?.next(prev, b, rangeInfo);
    const enabledSetup =
      detected && config.levelSetups.includes(detected.kind) ? detected : undefined;
    const level = config.confirmLevelNextCandle ? previousLevel : enabledSetup;
    previousLevel = config.confirmLevelNextCandle ? enabledSetup : undefined;

    const confirmLevel = (setup: NonNullable<typeof level>) => {
      if (!config.confirmLevelNextCandle || setup.target === undefined ||
          tradedLevels.has(setup.kind)) return evaluateLevel(setup);
      if (setup.side * (setup.target - prev.close) <= 0) {
        skippedSetups.push({ day, candleTime: prev.time, setupKind: setup.kind, reason: "targetAlreadyPassed" });
        return false;
      }
      const crosses = setup.side === 1 ? b.close > prev.high : b.close < prev.low;
      const touchesExit = setup.side === 1
        ? b.low <= setup.stop || b.high >= setup.target
        : b.high >= setup.stop || b.low <= setup.target;
      if (!crosses || touchesExit) {
        skippedSetups.push({
          day, candleTime: b.time, setupKind: setup.kind,
          reason: touchesExit ? "levelInvalidatedBeforeConfirmation" : "levelNoFollowThrough",
        });
        return false;
      }
      return evaluateLevel(setup);
    };
    if (level && confirmLevel(level)) {
      tradedLevels.add(level.kind);
      if (watch) {
        watch.status = "expired";
        watch = undefined;
      }
      continue;
    }

    // Priority 1: Retest confirmation
    if (retestCandidate) {
      const { side, watch: w } = retestCandidate;
      const edge = side === 1 ? high : low;
      const tightStop =
        side === 1
          ? Math.max(edge - band - width * 0.01, b.low - width * 0.01)
          : Math.min(edge + band + width * 0.01, b.high + width * 0.01);
      if (evaluateCandidate("Retest", side, tightStop, "tight")) {
        w.status = "confirmed";
        watch = undefined;
        continue;
      }
    }

    // Priority 2: Momentum continuation
    if (momentumCandidate) {
      const { side, watch: w } = momentumCandidate;
      const edge = side === 1 ? high : low;
      const tightStop =
        side === 1
          ? Math.max(edge - band, b.low - width * 0.01)
          : Math.min(edge + band, b.high + width * 0.01);
      if (evaluateCandidate("Momentum", side, tightStop, "tight")) {
        w.status = "confirmed";
        watch = undefined;
        continue;
      }
    }

    // Priority 3: Fakeout / Trap / Wick Rejection Reversal back inside ORB
    if (config.enableReversal && !activeTrade) {
      const lowSweep = config.requireReversalSweep
        ? b.low < low && b.close > low + band && b.close < mid
        : b.low <= low + band && b.close > low + band && b.close < mid;
      const highSweep = config.requireReversalSweep
        ? b.high > high && b.close < high - band && b.close > mid
        : b.high >= high - band && b.close < high - band && b.close > mid;
      const allowTrap = !!failedWatchJustClosed && !config.disableFailedBreakoutRev;
      const revSide: 1 | -1 | 0 = allowTrap
        ? (-failedWatchJustClosed!.side as 1 | -1)
        : lowSweep
          ? 1
          : highSweep
            ? -1
            : 0;
      if (failedWatchJustClosed && config.disableFailedBreakoutRev) {
        bump("failedBreakoutSkipped");
      } else if (revSide && armedRev[revSide]) {
        const isTrap = allowTrap;
        const extremeStop = isTrap
          ? revSide === 1
            ? Math.min(failedWatchJustClosed!.extreme, b.low) - width * 0.02
            : Math.max(failedWatchJustClosed!.extreme, b.high) + width * 0.02
          : revSide === 1
            ? Math.min(b.low, low) - width * 0.02
            : Math.max(b.high, high) + width * 0.02;
        if (evaluateCandidate("Reversal", revSide, extremeStop, "tight")) {
          continue;
        }
      }
    }

    // Priority 3.5: Optional Previous Day High / Low Liquidity Sweep Reversal
    if (config.enablePdhPdlSweep && !activeTrade && (pdh !== undefined || pdl !== undefined)) {
      const pdSweep = detectPdhPdlSweep({
        bar: b,
        pdh,
        pdl,
        minBodyRatio: config.minBodyRatio,
      });
      if (pdSweep && armedRev[pdSweep]) {
        const stop =
          pdSweep === 1
            ? b.low - Math.max(width * 0.02, 2)
            : b.high + Math.max(width * 0.02, 2);
        if (evaluateCandidate("Reversal", pdSweep, stop, "tight")) {
          continue;
        }
      }
    }

    // Priority 4: Fresh ORB Breakout (initiates watch for Retest/Momentum + optional direct entry)
    const breakSide: 1 | -1 | 0 =
      b.close > high && prev.close <= high
        ? 1
        : b.close < low && prev.close >= low
          ? -1
          : 0;
    if (breakSide && armedBreak[breakSide] && !watch && !activeTrade) {
      const edge = breakSide === 1 ? high : low;
      const newWatch: OrbProWatch = {
        side: breakSide,
        from: b.time,
        to: b.time,
        firstHigh: b.high,
        firstLow: b.low,
        bandLow: edge - band,
        bandHigh: edge + band,
        extreme: breakSide === 1 ? b.high : b.low,
        status: "pending",
        barsWaited: 0,
      };
      watches.push(newWatch);

      if (config.enableBreakout) {
        const tightStop =
          breakSide === 1
            ? Math.max(edge - band - width * 0.02, b.low - width * 0.02)
            : Math.min(edge + band + width * 0.02, b.high + width * 0.02);
        if (evaluateCandidate("Breakout", breakSide, tightStop, "tight")) {
          newWatch.status = "confirmed";
          continue;
        }
      }
      watch = newWatch;
    }
  }

  return {
    ranges,
    watches,
    signals,
    vwapByTime,
    skippedSetups,
    emaFast,
    emaSlow,
    emaTrend,
    atr,
    adx,
    plusDI,
    minusDI,
    supertrendLine,
    supertrendDir,
    filterStats,
    filterStatsByDay,
    summary: summarizeOrbProBacktest(signals, filterStats),
  };
}

// ---------------------------------------------------------------------------
// 6. Drawing / Chart Marks (Compatible with syncLayer)
// ---------------------------------------------------------------------------

export function drawOrbProSignal(
  signal: OrbProSignal,
  lastVisibleTime: number,
  visibleFrom = signal.entryBarTime,
  labelLevels = false,
): OrbProMark[] {
  const marks: OrbProMark[] = [];
  const up = signal.side === 1;
  const color = up
    ? signal.slSource === "level" ? "#16a34a" : "#0ea5e9"
    : "#e11d48";
  const prefix =
    signal.setupKind === "Reversal"
      ? "ORB REV"
      : signal.setupKind === "Retest"
        ? "ORB RETEST"
        : signal.setupKind === "Momentum"
          ? "ORB MOM"
          : signal.setupKind === "Breakout"
            ? "ORB BRK"
            : signal.setupKind;
  if (signal.entryBarTime >= visibleFrom && signal.entryBarTime <= lastVisibleTime) {
    marks.push({
      group: "orb",
      shape: up ? "arrow_up" : "arrow_down",
      text: `${prefix} ${up ? "BUY" : "SELL"} ${signal.entry.toFixed(2)} · ${signal.grade}${signal.highConviction ? " ★HC" : ""}`,
      color,
      hideText: labelLevels,
      points: [{ time: signal.entryBarTime, price: signal.entry }],
    });
  }

  const lineStart = Math.max(signal.entryBarTime, visibleFrom);
  const lineEnd = Math.min(lastVisibleTime, signal.settlement.exitTime ?? lastVisibleTime);
  const active = signal.settlement.outcome === "active";
  const trailEffective = signal.settlement.trailEffectiveTime;
  const initialStopEnd = Math.min(lineEnd, trailEffective ?? lineEnd);
  const breakevenStart = Math.max(lineStart, trailEffective ?? Infinity);
  if (initialStopEnd > lineStart) {
    marks.push({
      group: "orb",
      shape: "trend_line",
      text:
        signal.slSource === "premium" && signal.premiumSl !== undefined
          ? `SL ${signal.stop.toFixed(2)} (-${signal.premiumSl}p prem)`
          : `SL ${signal.stop.toFixed(2)}`,
      color: "#dc2626",
      dashed: true,
      extendRight: active && trailEffective === undefined,
      points: [
        { time: lineStart, price: signal.stop },
        { time: initialStopEnd, price: signal.stop },
      ],
    });
  }
  if (lineEnd > breakevenStart) {
    marks.push({
      group: "orb",
      shape: "trend_line",
      text: `SL at breakeven ${signal.entry.toFixed(2)}`,
      color: "#d97706",
      dashed: true,
      extendRight: active,
      points: [
        { time: breakevenStart, price: signal.entry },
        { time: lineEnd, price: signal.entry },
      ],
    });
  }
  if (lineEnd > lineStart) {
    marks.push({
      group: "orb",
      shape: "trend_line",
      text:
        signal.slSource === "premium" && signal.premiumTarget !== undefined
          ? `TGT ${signal.target.toFixed(2)} (+${signal.premiumTarget}p prem)`
          : `TGT ${signal.target.toFixed(2)}`,
      color: "#16a34a",
      dashed: true,
      extendRight: signal.settlement.outcome === "active",
      points: [
        { time: lineStart, price: signal.target },
        { time: lineEnd, price: signal.target },
      ],
    });
  }

  if (labelLevels && lineEnd >= lineStart) {
    const atBreakeven = breakevenStart === lineStart;
    for (const { label, price, color } of [
      { label: `Entry${atBreakeven ? " / SL at BE" : ""} ${signal.entry.toFixed(2)} · ${prefix} ${up ? "BUY" : "SELL"}`, price: signal.entry, color: "#2563eb" },
      ...(atBreakeven ? [] : [{ label: `SL ${signal.stop.toFixed(2)}`, price: signal.stop, color: "#dc2626" }]),
      { label: `Target ${signal.target.toFixed(2)}`, price: signal.target, color: "#16a34a" },
    ]) {
      marks.push({
        group: "orb",
        shape: "text",
        text: label,
        color,
        points: [{ time: lineStart, price }],
      });
    }
  }

  if (
    signal.settlement.trailedToBreakeven &&
    signal.settlement.trailTime !== undefined &&
    signal.settlement.trailTime >= visibleFrom &&
    signal.settlement.trailTime <= lastVisibleTime &&
    (active || labelLevels)
  ) {
    marks.push({
      group: "orb",
      shape: "text",
      text: "SL→BE",
      color: "#d97706",
      points: [{ time: signal.settlement.trailTime, price: signal.entry }],
    });
  }

  const outcome = signal.settlement.outcome;
  if (
    outcome !== "active" &&
    signal.settlement.exitTime !== undefined &&
    signal.settlement.exitTime >= visibleFrom &&
    signal.settlement.exitTime <= lastVisibleTime
  ) {
    const label =
      outcome === "target"
        ? "Target Hit"
        : outcome === "stop"
          ? "SL Hit"
          : outcome === "breakeven"
            ? signal.settlement.partialBooked
              ? "1R+BE Win"
              : "BE Hit"
            : outcome === "expired"
              ? "EOD Exit"
              : outcome === "unavailable"
                ? "Data missing"
                : "Ambiguous";
    const oColor =
      outcome === "target" || (outcome === "breakeven" && signal.settlement.partialBooked)
        ? "#16a34a"
        : outcome === "stop"
          ? "#dc2626"
          : "#d97706";
    marks.push({
      group: "orb",
      shape: "text",
      text: label,
      color: oColor,
      points: [
        {
          time: signal.settlement.exitTime,
          price: round2(signal.settlement.exitPrice ?? signal.entry),
        },
      ],
    });
  }

  return marks;
}

export function buildOrbProMarks(
  bars: readonly Candle[],
  result: OrbProResult,
  viewFrom: number,
  viewTo: number,
  showKeyLevels = true,
  labelLatest = true,
): OrbProMark[] {
  const marks: OrbProMark[] = [];
  const visibleBars = bars.filter((b) => b.time >= viewFrom && b.time <= viewTo);
  const lastBar = visibleBars.at(-1);
  if (!lastBar) return marks;
  const activeDay = dayOpen(lastBar.time);
  const lastVisibleTime = lastBar.time;
  // TradingView requires timestamps aligned to actual candles even after a pan.
  viewFrom = visibleBars[0]!.time;

  const range = result.ranges.find((r) => r.day === activeDay);
  if (range) {
    const start = Math.max(range.from, viewFrom);
    const boxEnd = Math.min(range.to, lastVisibleTime);
    if (boxEnd > start) {
      marks.push({
        group: "orb",
        shape: "rectangle",
        text: `15m ORB (${range.status.toUpperCase()})`,
        color: "#0ea5e9",
        points: [
          { time: start, price: range.low },
          { time: boxEnd, price: range.high },
        ],
      });
    }
    const lineStart = Math.max(range.to, viewFrom);
    if (lastVisibleTime > lineStart) {
      marks.push(
        {
          group: "orb",
          shape: "trend_line",
          text: `ORB High ${range.high.toFixed(2)}`,
          color: "#16a34a",
          points: [
            { time: lineStart, price: range.high },
            { time: lastVisibleTime, price: range.high },
          ],
        },
        {
          group: "orb",
          shape: "trend_line",
          text: `ORB Low ${range.low.toFixed(2)}`,
          color: "#dc2626",
          points: [
            { time: lineStart, price: range.low },
            { time: lastVisibleTime, price: range.low },
          ],
        },
        {
          group: "orb",
          shape: "trend_line",
          text: `ORB Mid ${range.mid.toFixed(2)}`,
          color: "#64748b",
          dashed: true,
          points: [
            { time: lineStart, price: range.mid },
            { time: lastVisibleTime, price: range.mid },
          ],
        },
      );
    }

    // Plot clean PDH, PDL, PDC & nearest Major Psychological round-number levels
    // only when reasonably close to current price (prevents Y-axis squishing).
    if (showKeyLevels && lastVisibleTime > start) {
      const refPrice = lastBar.close;
      const maxDist = refPrice * 0.02;
      const keyDefs: { price?: number; text: string; color: string }[] = [
        { price: range.pdh, text: `PDH ${range.pdh?.toFixed(2)}`, color: "#a855f7" },
        { price: range.pdl, text: `PDL ${range.pdl?.toFixed(2)}`, color: "#a855f7" },
        { price: range.pdc, text: `PDC ${range.pdc?.toFixed(2)}`, color: "#64748b" },
      ];
      for (const lvl of nearestPsychLevels(refPrice, 1)) {
        keyDefs.push({
          price: lvl.price,
          text: `PSYCH ${lvl.price}`,
          color: "#f59e0b",
        });
      }
      for (const { price, text, color } of keyDefs) {
        if (
          price === undefined ||
          !Number.isFinite(price) ||
          price <= 0 ||
          Math.abs(price - refPrice) > maxDist
        )
          continue;
        marks.push({
          group: "orb",
          shape: "trend_line",
          text,
          color,
          dashed: true,
          points: [
            { time: start, price: round2(price) },
            { time: lastVisibleTime, price: round2(price) },
          ],
        });
      }
    }
  }

  const vwapPoints = visibleBars.flatMap(({ time }) => {
    if (dayOpen(time) !== activeDay) return [];
    const price = result.vwapByTime.get(time);
    return price === undefined ? [] : [{ time, price: round2(price) }];
  });
  for (let i = 0; i + 1 < vwapPoints.length; i += 199) {
    marks.push({
      group: "orb",
      shape: "path",
      text: "Session VWAP",
      color: "#0891b2",
      points: vwapPoints.slice(i, i + 200),
    });
  }

  const visibleTrades = result.signals.filter((signal) =>
    signal.day === activeDay &&
    signal.entryBarTime <= lastVisibleTime &&
    (signal.settlement.exitTime ?? lastVisibleTime) >= viewFrom,
  );
  const latest = visibleTrades.at(-1);
  for (const signal of visibleTrades) {
    marks.push(
      ...drawOrbProSignal(signal, lastVisibleTime, viewFrom, labelLatest && signal === latest),
    );
  }

  return marks;
}
