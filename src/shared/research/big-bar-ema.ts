import { z } from "zod";
import { dayOpen, type Candle } from "../chart-strategies";

// Structurally compatible with `Mark` in src/main/browser/five-minute-patterns.ts
// so shared/ never imports from main/.
type Mark = {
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
  group?: "bigbar";
};

// ---------------------------------------------------------------------------
// Config schema (shared by IPC, Flash toolbar, Settings panel & BacktestPanel)
// ---------------------------------------------------------------------------
export const bigBarEmaConfigSchema = z
  .object({
    enabled: z.boolean().default(true),
    emaFastPeriod: z.number().int().min(3).max(50).default(9),
    emaSlowPeriod: z.number().int().min(5).max(100).default(15),
    emaTrendPeriod: z.number().int().min(20).max(200).default(50),
    atrPeriod: z.number().int().min(5).max(50).default(14),
    adxPeriod: z.number().int().min(5).max(50).default(14),
    minAdx: z.number().min(0).max(50).default(18),
    maxAdx: z.number().min(0).max(100).default(50),
    supertrendPeriod: z.number().int().min(5).max(30).default(10),
    supertrendMultiplier: z.number().min(1).max(6).default(3),
    bodyMultiplier: z.number().min(1).max(5).default(1.5),
    atrMultiplier: z.number().min(0.5).max(5).default(1.2),
    minBodyRatio: z.number().min(0.3).max(0.95).default(0.6),
    avgBodyLookback: z.number().int().min(5).max(30).default(10),
    breakoutWindow: z.number().int().min(1).max(6).default(3),
    crossoverLookback: z.number().int().min(1).max(15).default(5),
    rewardRatio: z.union([z.literal(1.5), z.literal(2), z.literal(3)]).default(2),
    slType: z.enum(["nearest", "bigbar", "ema15"]).default("nearest"),
    minGrade: z.enum(["B", "A", "A+"]).default("A"),
    maxRiskPct: z.number().min(0.0005).max(0.02).default(0.004), // 0.4%
    minEmaGapPct: z.number().min(0).max(0.005).default(0.0003), // 0.03%
    maxExtensionAtr: z.number().min(0.5).max(6).default(2.0),
    maxExtensionPct: z.number().min(0.001).max(0.02).default(0.0035), // 0.35%
    maxSignalsPerDay: z.number().int().min(1).max(10).default(2),
    sameDirectionCooldown: z.number().int().min(0).max(20).default(5),
    trailingToBreakeven: z.boolean().default(true),
    partialBookAtOneR: z.boolean().default(false),
    requireTrendSlope: z.boolean().default(true),
    requireEmaTrend: z.boolean().default(false),
    requireDiAlignment: z.boolean().default(true),
    requireSupertrend: z.boolean().default(false),
    requireStrongConfirm: z.boolean().default(true),
    stopDayAfterLoss: z.boolean().default(true),
    stopDayAfterWin: z.boolean().default(false),
    skipLunchChop: z.boolean().default(false),
    skipExhaustion: z.boolean().default(true),
    alertsEnabled: z.boolean().default(true),
    // Option Scalping Mode (maps fixed premium SL/TGT onto main index chart via Delta)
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
  });

export type BigBarEmaConfig = z.infer<typeof bigBarEmaConfigSchema>;

export const defaultBigBarEmaConfig: BigBarEmaConfig =
  bigBarEmaConfigSchema.parse({});

export type BigBarEmaPreset =
  | "scalp"
  | "highWinRate"
  | "balanced"
  | "active"
  | "strict";

export function mapPremiumToIndex(
  premiumSlPoints: number,
  premiumTargetPoints: number,
  optionDelta: number,
) {
  const delta = Math.max(0.2, Math.min(0.95, optionDelta));
  return {
    delta,
    spotSlPoints: round2(premiumSlPoints / delta),
    spotTargetPoints: round2(premiumTargetPoints / delta),
    rewardRatio: round2(premiumTargetPoints / premiumSlPoints),
  };
}

export const bigBarEmaPresets: Record<
  BigBarEmaPreset,
  { label: string; description: string; patch: Partial<BigBarEmaConfig> }
> = {
  scalp: {
    label: "Scalp (10/20 Prem)",
    description:
      "10 pt premium SL / 20 pt premium Target mapped onto main index chart via Delta (0.50 ATM → 20 idx SL / 40 idx TGT)",
    patch: {
      scalpMode: true,
      premiumSlPoints: 10,
      premiumTargetPoints: 20,
      optionDelta: 0.5,
      rewardRatio: 2,
      partialBookAtOneR: false,
      trailingToBreakeven: true,
      minGrade: "A",
      maxSignalsPerDay: 3,
      stopDayAfterLoss: false,
      stopDayAfterWin: false,
      minAdx: 18,
      maxAdx: 50,
      requireDiAlignment: true,
      requireEmaTrend: false,
      requireSupertrend: false,
      requireStrongConfirm: true,
      minEmaGapPct: 0.0003,
    },
  },
  highWinRate: {
    label: "High Win-Rate (1R Book)",
    description:
      "50% book @ 1R + SL→BE · Target 1:1.5 · 1 Best Trade/Day (stop after win/loss) · ADX 18–50 · Grade A/A+",
    patch: {
      scalpMode: false,
      rewardRatio: 1.5,
      partialBookAtOneR: true,
      trailingToBreakeven: true,
      minGrade: "A",
      maxSignalsPerDay: 1,
      stopDayAfterLoss: true,
      stopDayAfterWin: true,
      minAdx: 18,
      maxAdx: 50,
      requireDiAlignment: true,
      requireEmaTrend: false,
      requireSupertrend: false,
      requireStrongConfirm: true,
      minEmaGapPct: 0.0003,
    },
  },
  active: {
    label: "Active (More Trades)",
    description:
      "EMA 9/15 + slope · min Grade B · max 3/day · 1:2 R:R · no ADX/EMA50/Supertrend gate",
    patch: {
      scalpMode: false,
      rewardRatio: 2,
      partialBookAtOneR: false,
      minGrade: "B",
      maxSignalsPerDay: 3,
      stopDayAfterLoss: false,
      stopDayAfterWin: false,
      minAdx: 0,
      maxAdx: 0,
      requireDiAlignment: false,
      requireEmaTrend: false,
      requireSupertrend: false,
      requireStrongConfirm: false,
      minEmaGapPct: 0.0003,
    },
  },
  balanced: {
    label: "Balanced (1:2 R:R)",
    description:
      "EMA 9/15 + slope + ADX 18–50 + DI align + Strong Confirm · Grade A/A+ · max 2/day · stop after 1 SL",
    patch: {
      scalpMode: false,
      rewardRatio: 2,
      partialBookAtOneR: false,
      minGrade: "A",
      maxSignalsPerDay: 2,
      stopDayAfterLoss: true,
      stopDayAfterWin: false,
      minAdx: 18,
      maxAdx: 50,
      requireDiAlignment: true,
      requireEmaTrend: false,
      requireSupertrend: false,
      requireStrongConfirm: true,
      minEmaGapPct: 0.0003,
    },
  },
  strict: {
    label: "Strict (Ultra Selective)",
    description:
      "EMA 9/15 + EMA 50 + Supertrend(10,3) + ADX 22–45 + Grade A+ only · max 2/day",
    patch: {
      scalpMode: false,
      rewardRatio: 2,
      partialBookAtOneR: false,
      minGrade: "A+",
      maxSignalsPerDay: 2,
      stopDayAfterLoss: true,
      stopDayAfterWin: false,
      minAdx: 22,
      maxAdx: 45,
      requireDiAlignment: true,
      requireEmaTrend: true,
      requireSupertrend: true,
      requireStrongConfirm: true,
      minEmaGapPct: 0.0004,
    },
  },
};

export type KeyLevels = {
  pdh?: number;
  pdl?: number;
  orbHigh?: number;
  orbLow?: number;
  dayHigh?: number;
  dayLow?: number;
};

export type BigBarDetection = {
  index: number;
  bar: Candle;
  side: 1 | -1;
  body: number;
  range: number;
  bodyRatio: number;
  avgBody: number;
  atr: number;
  bodyMultiple: number;
  atrMultiple: number;
  trigger: "avgBody" | "atr" | "both";
  brokenLevels: string[];
  highConviction: boolean;
};

export type BigBarEmaOutcome =
  | "target"
  | "stop"
  | "breakeven"
  | "expired"
  | "active"
  | "ambiguous";

export type BigBarEmaSettlement = {
  outcome: BigBarEmaOutcome;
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
};

export type BigBarEmaSetup = {
  id: string;
  day: number;
  setupTime: number;
  setupClose: number;
  side: 1 | -1;
  status: "pending" | "confirmed" | "expired" | "skipped";
  reason?: string;
  filterKey?: string;
  bar: Candle;
  bodyPercent: number;
  bodyMultiple: number;
  atrMultiple: number;
  emaFast: number;
  emaSlow: number;
  emaTrend?: number;
  atr: number;
  adx?: number;
  supertrendDir?: 1 | -1 | 0;
  highConviction: boolean;
  brokenLevels: string[];
  freshCrossover: boolean;
  trendScore: number;
  grade: "A+" | "A" | "B";
  confirmedTime?: number;
};

export type BigBarEmaSignal = {
  id: string;
  strategy: "Big Bar";
  day: number;
  side: 1 | -1;
  setupTime: number;
  setupBar: Candle;
  entryBarTime: number; // open timestamp of confirming candle
  confirmed: number; // close timestamp of confirming candle (entryBarTime + step)
  entry: number;
  stop: number;
  target: number;
  slSource: "bigbar" | "ema15" | "premium";
  premiumSl?: number;
  premiumTarget?: number;
  optionDelta?: number;
  risk: number;
  riskPct: number;
  rewardRatio: number;
  emaFast: number;
  emaSlow: number;
  emaTrend?: number;
  atr: number;
  adx?: number;
  plusDI?: number;
  minusDI?: number;
  supertrendDir?: 1 | -1 | 0;
  highConviction: boolean;
  brokenLevels: string[];
  freshCrossover: boolean;
  trendScore: number;
  grade: "A+" | "A" | "B";
  tags: string[];
  settlement: BigBarEmaSettlement;
};

export type BigBarEmaSummary = {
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
  scalpMode?: boolean;
  totalPremiumPoints?: number;
  totalGrossInr?: number;
  totalNetInr?: number;
  filterStats?: Record<string, number>;
};

export type BigBarEmaResult = {
  emaFast: number[];
  emaSlow: number[];
  emaTrend: number[];
  atr: number[];
  adx: number[];
  plusDI: number[];
  minusDI: number[];
  supertrendLine: number[];
  supertrendDir: (1 | -1 | 0)[];
  setups: BigBarEmaSetup[];
  signals: BigBarEmaSignal[];
  filterStats: Record<string, number>;
  summary: BigBarEmaSummary;
};

const SESSION_LEN = 22500; // 09:15 to 15:30 IST
const WINDOW_START_OFFSET = 300; // 09:20 IST (skip first 5m 09:15 candle)
const WINDOW_END_OFFSET = 19800; // 14:45 IST
const LUNCH_START_OFFSET = 9000; // 11:45 IST (09:15 + 150m)
const LUNCH_END_OFFSET = 14400; // 13:15 IST (09:15 + 240m)
const EPS = 1e-9;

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

// ---------------------------------------------------------------------------
// 1. Pure Indicator Functions (EMA, ATR, ADX/+DI/-DI, Supertrend)
// ---------------------------------------------------------------------------

/**
 * SMA-seeded Exponential Moving Average (EMA).
 */
export function calcEMA(values: readonly number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  if (!Number.isInteger(period) || period <= 0) return out;
  const alpha = 2 / (period + 1);
  let count = 0;
  let sum = 0;
  let ema = NaN;
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (!Number.isFinite(v)) {
      count = 0;
      sum = 0;
      ema = NaN;
      continue;
    }
    count++;
    if (count < period) {
      sum += v;
    } else if (count === period) {
      sum += v;
      ema = sum / period;
      out[i] = ema;
    } else {
      ema = ema + alpha * (v - ema);
      out[i] = ema;
    }
  }
  return out;
}

/**
 * Wilder's Average True Range ATR(period).
 */
export function calcATR(bars: readonly Candle[], period = 14): number[] {
  const out = new Array<number>(bars.length).fill(NaN);
  if (!Number.isInteger(period) || period <= 0 || bars.length === 0) return out;
  let count = 0;
  let sum = 0;
  let atr = NaN;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]!;
    const prev = i > 0 ? bars[i - 1]! : undefined;
    const tr = prev
      ? Math.max(
          b.high - b.low,
          Math.abs(b.high - prev.close),
          Math.abs(b.low - prev.close),
        )
      : b.high - b.low;
    if (!Number.isFinite(tr) || tr < 0) {
      count = 0;
      sum = 0;
      atr = NaN;
      continue;
    }
    count++;
    if (count < period) {
      sum += tr;
    } else if (count === period) {
      sum += tr;
      atr = sum / period;
      out[i] = atr;
    } else {
      atr = (atr * (period - 1) + tr) / period;
      out[i] = atr;
    }
  }
  return out;
}

/**
 * Wilder's Directional Movement Index: ADX, +DI, -DI.
 * ADX >= 20 confirms genuine directional trend (sideways chop reject karta hai).
 */
export function calcADX(
  bars: readonly Candle[],
  period = 14,
): { adx: number[]; plusDI: number[]; minusDI: number[] } {
  const n = bars.length;
  const adx = new Array<number>(n).fill(NaN);
  const plusDI = new Array<number>(n).fill(NaN);
  const minusDI = new Array<number>(n).fill(NaN);
  if (!Number.isInteger(period) || period <= 0 || n < period + 1) {
    return { adx, plusDI, minusDI };
  }

  let trSum = 0;
  let dmPlusSum = 0;
  let dmMinusSum = 0;
  let trSmooth = NaN;
  let dmPlusSmooth = NaN;
  let dmMinusSmooth = NaN;
  let dxCount = 0;
  let dxSum = 0;
  let adxVal = NaN;

  for (let i = 1; i < n; i++) {
    const curr = bars[i]!;
    const prev = bars[i - 1]!;
    const tr = Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prev.close),
      Math.abs(curr.low - prev.close),
    );
    const upMove = curr.high - prev.high;
    const downMove = prev.low - curr.low;
    const dmPlus = upMove > downMove && upMove > 0 ? upMove : 0;
    const dmMinus = downMove > upMove && downMove > 0 ? downMove : 0;

    if (i < period) {
      trSum += tr;
      dmPlusSum += dmPlus;
      dmMinusSum += dmMinus;
      continue;
    }
    if (i === period) {
      trSmooth = trSum + tr;
      dmPlusSmooth = dmPlusSum + dmPlus;
      dmMinusSmooth = dmMinusSum + dmMinus;
    } else {
      trSmooth = trSmooth - trSmooth / period + tr;
      dmPlusSmooth = dmPlusSmooth - dmPlusSmooth / period + dmPlus;
      dmMinusSmooth = dmMinusSmooth - dmMinusSmooth / period + dmMinus;
    }

    const pdi = trSmooth > 0 ? (100 * dmPlusSmooth) / trSmooth : 0;
    const mdi = trSmooth > 0 ? (100 * dmMinusSmooth) / trSmooth : 0;
    plusDI[i] = pdi;
    minusDI[i] = mdi;

    const diSum = pdi + mdi;
    const dx = diSum > 0 ? (100 * Math.abs(pdi - mdi)) / diSum : 0;
    dxCount++;
    if (dxCount < period) {
      dxSum += dx;
    } else if (dxCount === period) {
      dxSum += dx;
      adxVal = dxSum / period;
      adx[i] = adxVal;
    } else {
      adxVal = (adxVal * (period - 1) + dx) / period;
      adx[i] = adxVal;
    }
  }

  return { adx, plusDI, minusDI };
}

/**
 * Classic TradingView Supertrend(period, multiplier).
 * Returns direction `1` (bullish), `-1` (bearish), ya `0` (warm-up).
 */
export function calcSupertrend(
  bars: readonly Candle[],
  period = 10,
  multiplier = 3,
): { line: number[]; direction: (1 | -1 | 0)[] } {
  const n = bars.length;
  const line = new Array<number>(n).fill(NaN);
  const direction = new Array<1 | -1 | 0>(n).fill(0);
  const atr = calcATR(bars, period);

  let prevFinalUpper = NaN;
  let prevFinalLower = NaN;
  let prevDir: 1 | -1 | 0 = 0;

  for (let i = 0; i < n; i++) {
    const a = atr[i]!;
    if (!Number.isFinite(a)) continue;
    const b = bars[i]!;
    const hl2 = (b.high + b.low) / 2;
    const basicUpper = hl2 + multiplier * a;
    const basicLower = hl2 - multiplier * a;

    if (prevDir === 0) {
      prevFinalUpper = basicUpper;
      prevFinalLower = basicLower;
      prevDir = b.close >= hl2 ? 1 : -1;
      line[i] = prevDir === 1 ? prevFinalLower : prevFinalUpper;
      direction[i] = prevDir;
      continue;
    }

    const prevClose = bars[i - 1]!.close;
    const finalUpper =
      basicUpper < prevFinalUpper || prevClose > prevFinalUpper
        ? basicUpper
        : prevFinalUpper;
    const finalLower =
      basicLower > prevFinalLower || prevClose < prevFinalLower
        ? basicLower
        : prevFinalLower;

    let dir: 1 | -1 = prevDir;
    if (prevDir === 1 && b.close < finalLower) dir = -1;
    else if (prevDir === -1 && b.close > finalUpper) dir = 1;

    prevFinalUpper = finalUpper;
    prevFinalLower = finalLower;
    prevDir = dir;
    direction[i] = dir;
    line[i] = dir === 1 ? finalLower : finalUpper;
  }

  return { line, direction };
}

/**
 * Strictly prior closed bars se important intraday levels nikalta hai (no lookahead).
 */
export function resolveKeyLevels(
  bars: readonly Candle[],
  index: number,
  step: number,
  override?: KeyLevels,
): KeyLevels {
  const bar = bars[index]!;
  const todayOpen = dayOpen(bar.time);
  let pdh: number | undefined;
  let pdl: number | undefined;
  let orbHigh: number | undefined;
  let orbLow: number | undefined;
  let dayHigh: number | undefined;
  let dayLow: number | undefined;

  let prevDayOpen: number | undefined;
  for (let j = index - 1; j >= 0; j--) {
    const b = bars[j]!;
    const d = dayOpen(b.time);
    if (d === todayOpen) {
      dayHigh = dayHigh === undefined ? b.high : Math.max(dayHigh, b.high);
      dayLow = dayLow === undefined ? b.low : Math.min(dayLow, b.low);
      if (b.time + step <= todayOpen + 900) {
        orbHigh = orbHigh === undefined ? b.high : Math.max(orbHigh, b.high);
        orbLow = orbLow === undefined ? b.low : Math.min(orbLow, b.low);
      }
    } else if (d < todayOpen) {
      if (prevDayOpen === undefined) prevDayOpen = d;
      if (d === prevDayOpen) {
        pdh = pdh === undefined ? b.high : Math.max(pdh, b.high);
        pdl = pdl === undefined ? b.low : Math.min(pdl, b.low);
      } else {
        break;
      }
    }
  }

  return {
    pdh: override?.pdh ?? pdh,
    pdl: override?.pdl ?? pdl,
    orbHigh:
      override?.orbHigh ?? (bar.time >= todayOpen + 900 ? orbHigh : undefined),
    orbLow:
      override?.orbLow ?? (bar.time >= todayOpen + 900 ? orbLow : undefined),
    dayHigh: override?.dayHigh ?? dayHigh,
    dayLow: override?.dayLow ?? dayLow,
  };
}

// ---------------------------------------------------------------------------
// 2. Pure Big Bar Detection
// ---------------------------------------------------------------------------

/**
 * Ek closed candle ko check karta hai ki wo genuine momentum Big Bar hai ya nahi.
 * Rejection candles (badi wick, <minBodyRatio body) ko reject karta hai.
 */
export function detectBigBar(
  bars: readonly Candle[],
  index: number,
  atrValues: readonly number[],
  config: BigBarEmaConfig = defaultBigBarEmaConfig,
  levels?: KeyLevels,
): BigBarDetection | null {
  const lookback = config.avgBodyLookback;
  if (index < lookback || index >= bars.length) return null;
  const bar = bars[index]!;
  const body = Math.abs(bar.close - bar.open);
  const range = bar.high - bar.low;
  if (range <= 0 || body <= 0) return null;

  const side: 1 | -1 = bar.close > bar.open ? 1 : -1;
  const bodyRatio = body / range;
  const tol =
    8 * Number.EPSILON * Math.max(Math.abs(bar.high), Math.abs(bar.low));
  if (bodyRatio + 1e-9 < config.minBodyRatio) return null;

  let bodySum = 0;
  for (let j = index - lookback; j < index; j++) {
    const b = bars[j]!;
    bodySum += Math.abs(b.close - b.open);
  }
  const avgBody = bodySum / lookback;
  const atr = atrValues[index] ?? NaN;

  const byAvg = avgBody > 0 && body + tol >= config.bodyMultiplier * avgBody;
  const byAtr =
    Number.isFinite(atr) && atr > 0 && body + tol >= config.atrMultiplier * atr;
  if (!byAvg && !byAtr) return null;

  const brokenLevels: string[] = [];
  if (levels) {
    if (side === 1) {
      if (
        levels.pdh !== undefined &&
        bar.open <= levels.pdh &&
        bar.close > levels.pdh
      )
        brokenLevels.push("PDH");
      if (
        levels.orbHigh !== undefined &&
        bar.open <= levels.orbHigh &&
        bar.close > levels.orbHigh
      )
        brokenLevels.push("ORB High");
      if (
        levels.dayHigh !== undefined &&
        bar.open <= levels.dayHigh &&
        bar.close > levels.dayHigh
      )
        brokenLevels.push("Day High");
    } else {
      if (
        levels.pdl !== undefined &&
        bar.open >= levels.pdl &&
        bar.close < levels.pdl
      )
        brokenLevels.push("PDL");
      if (
        levels.orbLow !== undefined &&
        bar.open >= levels.orbLow &&
        bar.close < levels.orbLow
      )
        brokenLevels.push("ORB Low");
      if (
        levels.dayLow !== undefined &&
        bar.open >= levels.dayLow &&
        bar.close < levels.dayLow
      )
        brokenLevels.push("Day Low");
    }
  }

  return {
    index,
    bar,
    side,
    body,
    range,
    bodyRatio,
    avgBody,
    atr,
    bodyMultiple: avgBody > 0 ? body / avgBody : 0,
    atrMultiple: Number.isFinite(atr) && atr > 0 ? body / atr : 0,
    trigger: byAvg && byAtr ? "both" : byAvg ? "avgBody" : "atr",
    brokenLevels,
    highConviction: brokenLevels.length > 0,
  };
}

function hasFreshCrossover(
  emaFast: readonly number[],
  emaSlow: readonly number[],
  index: number,
  side: 1 | -1,
  lookback: number,
): boolean {
  const from = Math.max(1, index - lookback + 1);
  for (let j = from; j <= index; j++) {
    const fPrev = emaFast[j - 1]!;
    const sPrev = emaSlow[j - 1]!;
    const fNow = emaFast[j]!;
    const sNow = emaSlow[j]!;
    if (![fPrev, sPrev, fNow, sNow].every(Number.isFinite)) continue;
    if (side === 1 && fPrev <= sPrev && fNow > sNow) return true;
    if (side === -1 && fPrev >= sPrev && fNow < sNow) return true;
  }
  return false;
}

function isExhaustedRun(
  bars: readonly Candle[],
  index: number,
  side: 1 | -1,
  avgBody: number,
): boolean {
  if (index < 3 || avgBody <= 0) return false;
  let bigSame = 0;
  for (let j = index - 3; j < index; j++) {
    const b = bars[j]!;
    const bSide = b.close > b.open ? 1 : b.close < b.open ? -1 : 0;
    if (bSide === side && Math.abs(b.close - b.open) >= 1.2 * avgBody) {
      bigSame++;
    }
  }
  return bigSame >= 3;
}

function computeTrendScore(input: {
  emaGapPct: number;
  slopeAligned: boolean;
  emaTrendAligned: boolean;
  supertrendAligned: boolean;
  adxVal: number;
  adxRising: boolean;
  springboardNearEma: boolean;
  highConviction: boolean;
  freshCrossover: boolean;
  bodyRatio: number;
  bodyMultiple: number;
  atrMultiple: number;
}): { score: number; grade: "A+" | "A" | "B" } {
  let score = 20;
  if (input.slopeAligned) score += 12;
  if (input.emaTrendAligned) score += 12;
  if (input.supertrendAligned) score += 10;
  if (Number.isFinite(input.adxVal) && input.adxVal >= 25) score += 10;
  else if (Number.isFinite(input.adxVal) && input.adxVal >= 20) score += 5;
  if (input.adxRising) score += 5;
  if (input.springboardNearEma) score += 8;
  if (input.emaGapPct >= 0.0008) score += 6;
  else if (input.emaGapPct >= 0.0005) score += 3;
  if (input.highConviction) score += 12;
  if (input.freshCrossover) score += 6;
  if (input.bodyRatio >= 0.75) score += 5;
  if (input.bodyMultiple >= 2 || input.atrMultiple >= 1.8) score += 4;
  const clamped = Math.min(100, Math.round(score));
  const grade = clamped >= 80 ? "A+" : clamped >= 65 ? "A" : "B";
  return { score: clamped, grade };
}

function checkTrendAlignment(
  bar: Candle,
  side: 1 | -1,
  i: number,
  emaFast: readonly number[],
  emaSlow: readonly number[],
  emaTrend: readonly number[],
  atr: readonly number[],
  adx: readonly number[],
  plusDI: readonly number[],
  minusDI: readonly number[],
  supertrendDir: readonly (1 | -1 | 0)[],
  config: BigBarEmaConfig,
): {
  ok: boolean;
  reason?: string;
  filterKey?: string;
  emaGapPct: number;
  slopeAligned: boolean;
  emaTrendAligned: boolean;
  supertrendAligned: boolean;
  adxVal: number;
  adxRising: boolean;
  springboardNearEma: boolean;
} {
  const f = emaFast[i]!;
  const s = emaSlow[i]!;
  const a = atr[i]!;
  const t = emaTrend[i]!;
  const adxVal = adx[i]!;
  const prevAdx = i > 0 ? adx[i - 1]! : NaN;
  const pdi = plusDI[i]!;
  const mdi = minusDI[i]!;
  const st = supertrendDir[i] ?? 0;

  const baseFail = {
    ok: false,
    emaGapPct: 0,
    slopeAligned: false,
    emaTrendAligned: false,
    supertrendAligned: false,
    adxVal,
    adxRising: false,
    springboardNearEma: false,
  };

  if (
    !Number.isFinite(f) ||
    !Number.isFinite(s) ||
    !Number.isFinite(a) ||
    a <= 0
  ) {
    return {
      ...baseFail,
      filterKey: "warmup",
      reason: "Warm-up (EMA/ATR ready nahi)",
    };
  }
  const emaGapPct = Math.abs(f - s) / bar.close;
  if (emaGapPct + EPS < config.minEmaGapPct) {
    return {
      ...baseFail,
      emaGapPct,
      filterKey: "emaGap",
      reason: `Sideways chop (EMA gap ${(emaGapPct * 100).toFixed(3)}% < ${(config.minEmaGapPct * 100).toFixed(2)}%)`,
    };
  }
  if (side === 1) {
    if (!(f > s && bar.close > f && bar.close > s)) {
      return {
        ...baseFail,
        emaGapPct,
        filterKey: "trendMismatch",
        reason: "Bullish trend mismatch (EMA9 > EMA15 aur close dono ke upar nahi)",
      };
    }
  } else {
    if (!(f < s && bar.close < f && bar.close < s)) {
      return {
        ...baseFail,
        emaGapPct,
        filterKey: "trendMismatch",
        reason: "Bearish trend mismatch (EMA9 < EMA15 aur close dono ke neeche nahi)",
      };
    }
  }

  const fPrev = i > 0 ? emaFast[i - 1]! : NaN;
  const sPrev = i > 0 ? emaSlow[i - 1]! : NaN;
  const slopeAligned =
    Number.isFinite(fPrev) &&
    Number.isFinite(sPrev) &&
    (side === 1 ? f > fPrev && s >= sPrev : f < fPrev && s <= sPrev);

  if (config.requireTrendSlope && !slopeAligned) {
    return {
      ...baseFail,
      emaGapPct,
      slopeAligned,
      filterKey: "slope",
      reason: "Trend slope weak (EMA9/EMA15 direction me move nahi kar rahe)",
    };
  }

  const emaTrendAligned =
    Number.isFinite(t) && (side === 1 ? bar.close > t : bar.close < t);
  if (config.requireEmaTrend) {
    if (!Number.isFinite(t)) {
      return {
        ...baseFail,
        emaGapPct,
        slopeAligned,
        filterKey: "warmup",
        reason: `Warm-up (EMA ${config.emaTrendPeriod} ready nahi)`,
      };
    }
    if (!emaTrendAligned) {
      return {
        ...baseFail,
        emaGapPct,
        slopeAligned,
        emaTrendAligned,
        filterKey: "emaTrend",
        reason: `Counter-trend vs EMA ${config.emaTrendPeriod} (${t.toFixed(2)})`,
      };
    }
  }

  if (config.minAdx > 0) {
    if (!Number.isFinite(adxVal)) {
      return {
        ...baseFail,
        emaGapPct,
        slopeAligned,
        emaTrendAligned,
        filterKey: "warmup",
        reason: `Warm-up (ADX ${config.adxPeriod} ready nahi)`,
      };
    }
    if (adxVal < config.minAdx) {
      return {
        ...baseFail,
        emaGapPct,
        slopeAligned,
        emaTrendAligned,
        filterKey: "adx",
        reason: `Weak trend strength (ADX ${adxVal.toFixed(1)} < ${config.minAdx})`,
      };
    }
  }

  if (config.maxAdx > 0 && Number.isFinite(adxVal) && adxVal > config.maxAdx) {
    return {
      ...baseFail,
      emaGapPct,
      slopeAligned,
      emaTrendAligned,
      filterKey: "adxExhausted",
      reason: `Trend exhausted (ADX ${adxVal.toFixed(1)} > ${config.maxAdx})`,
    };
  }

  const diAligned =
    Number.isFinite(pdi) &&
    Number.isFinite(mdi) &&
    (side === 1 ? pdi > mdi : mdi > pdi);
  if (config.requireDiAlignment) {
    if (!Number.isFinite(pdi) || !Number.isFinite(mdi)) {
      return {
        ...baseFail,
        emaGapPct,
        slopeAligned,
        emaTrendAligned,
        filterKey: "warmup",
        reason: `Warm-up (+DI/-DI ${config.adxPeriod} ready nahi)`,
      };
    }
    if (!diAligned) {
      return {
        ...baseFail,
        emaGapPct,
        slopeAligned,
        emaTrendAligned,
        filterKey: "di",
        reason: `DI mismatch (+DI ${pdi.toFixed(1)} / -DI ${mdi.toFixed(1)})`,
      };
    }
  }

  const supertrendAligned = st === side;
  if (config.requireSupertrend) {
    if (st === 0) {
      return {
        ...baseFail,
        emaGapPct,
        slopeAligned,
        emaTrendAligned,
        filterKey: "warmup",
        reason: "Warm-up (Supertrend ready nahi)",
      };
    }
    if (!supertrendAligned) {
      return {
        ...baseFail,
        emaGapPct,
        slopeAligned,
        emaTrendAligned,
        supertrendAligned,
        filterKey: "supertrend",
        reason: `Supertrend(${config.supertrendPeriod},${config.supertrendMultiplier}) opposite hai`,
      };
    }
  }

  const distance = Math.abs(bar.close - f);
  const extPct = distance / bar.close;
  if (distance > config.maxExtensionAtr * a || extPct > config.maxExtensionPct) {
    return {
      ...baseFail,
      emaGapPct,
      slopeAligned,
      emaTrendAligned,
      supertrendAligned,
      filterKey: "overextended",
      reason: `Overextended (${(distance / a).toFixed(2)}× ATR / ${(extPct * 100).toFixed(2)}% EMA9 se door)`,
    };
  }

  const adxRising = Number.isFinite(adxVal) && Number.isFinite(prevAdx) && adxVal >= prevAdx;
  const springboardNearEma = Math.abs(bar.open - f) <= 1.2 * a;

  return {
    ok: true,
    emaGapPct,
    slopeAligned,
    emaTrendAligned,
    supertrendAligned,
    adxVal,
    adxRising,
    springboardNearEma,
  };
}

// ---------------------------------------------------------------------------
// 3. Signal Settlement with Optional Trailing SL to Breakeven at 1R
// ---------------------------------------------------------------------------

export function settleBigBarEmaTrade(
  signal: Pick<
    BigBarEmaSignal,
    "side" | "confirmed" | "entry" | "stop" | "target" | "risk"
  >,
  bars: readonly Candle[],
  startIndex: number,
  step: number,
  config: Pick<BigBarEmaConfig, "trailingToBreakeven" | "partialBookAtOneR">,
): BigBarEmaSettlement {
  const day = dayOpen(signal.confirmed - 1);
  const sessionEnd = day + SESSION_LEN;
  let activeStop = signal.stop;
  let trailedToBreakeven = false;
  let partialBooked = false;
  let trailTime: number | undefined;
  const oneR = signal.entry + signal.side * signal.risk;

  const realizedPoints = (exitPrice: number) => {
    const raw = signal.side * (exitPrice - signal.entry);
    if (!partialBooked) return raw;
    // 50% booked at +1R, remaining 50% exits at exitPrice
    return 0.5 * signal.risk + 0.5 * raw;
  };

  for (let j = startIndex; j < bars.length; j++) {
    const b = bars[j]!;
    if (b.time < signal.confirmed) continue;
    if (b.time >= sessionEnd || dayOpen(b.time) !== day) break;

    const hitStop =
      signal.side === 1 ? b.low <= activeStop : b.high >= activeStop;
    const hitTarget =
      signal.side === 1 ? b.high >= signal.target : b.low <= signal.target;

    if (signal.side * (b.open - activeStop) <= 0) {
      const exitPrice = b.open;
      const points = realizedPoints(exitPrice);
      return {
        outcome:
          trailedToBreakeven && Math.abs(signal.side * (exitPrice - signal.entry)) < 0.05
            ? "breakeven"
            : partialBooked && points > 0
              ? "breakeven"
              : "stop",
        exitTime: b.time,
        exitPrice: round2(exitPrice),
        points: round2(points),
        rMultiple: round2(points / signal.risk),
        trailedToBreakeven,
        partialBooked,
        trailTime,
      };
    }
    if (signal.side * (b.open - signal.target) >= 0) {
      const exitPrice = b.open;
      const points = realizedPoints(exitPrice);
      return {
        outcome: "target",
        exitTime: b.time,
        exitPrice: round2(exitPrice),
        points: round2(points),
        rMultiple: round2(points / signal.risk),
        trailedToBreakeven,
        partialBooked,
        trailTime,
      };
    }

    if (hitStop && hitTarget) {
      return {
        outcome: "ambiguous",
        exitTime: b.time,
        trailedToBreakeven,
        partialBooked,
        trailTime,
      };
    }
    if (hitStop) {
      const points = realizedPoints(activeStop);
      return {
        outcome: trailedToBreakeven ? "breakeven" : "stop",
        exitTime: b.time,
        exitPrice: round2(activeStop),
        points: round2(points),
        rMultiple: round2(points / signal.risk),
        trailedToBreakeven,
        partialBooked,
        trailTime,
      };
    }
    if (hitTarget) {
      const points = realizedPoints(signal.target);
      return {
        outcome: "target",
        exitTime: b.time,
        exitPrice: round2(signal.target),
        points: round2(points),
        rMultiple: round2(points / signal.risk),
        trailedToBreakeven,
        partialBooked,
        trailTime,
      };
    }

    if (
      (config.trailingToBreakeven || config.partialBookAtOneR) &&
      !trailedToBreakeven
    ) {
      const hitOneR = signal.side === 1 ? b.high >= oneR : b.low <= oneR;
      if (hitOneR) {
        activeStop = signal.entry;
        trailedToBreakeven = true;
        if (config.partialBookAtOneR) partialBooked = true;
        trailTime = b.time;
      }
    }

    if (b.time + step >= sessionEnd) {
      const points = realizedPoints(b.close);
      return {
        outcome: "expired",
        exitTime: b.time,
        exitPrice: round2(b.close),
        points: round2(points),
        rMultiple: round2(points / signal.risk),
        trailedToBreakeven,
        partialBooked,
        trailTime,
      };
    }
  }

  return { outcome: "active", trailedToBreakeven, partialBooked, trailTime };
}

// ---------------------------------------------------------------------------
// 4. Pure Signal Generator (Single Setup → Confirmed Entry)
// ---------------------------------------------------------------------------

export function generateSignal(input: {
  bars: readonly Candle[];
  setupIndex: number;
  confirmIndex: number;
  detection: BigBarDetection;
  emaFast: readonly number[];
  emaSlow: readonly number[];
  emaTrend?: readonly number[];
  atr: readonly number[];
  adx?: readonly number[];
  plusDI?: readonly number[];
  minusDI?: readonly number[];
  supertrendDir?: readonly (1 | -1 | 0)[];
  step: number;
  config: BigBarEmaConfig;
  freshCrossover: boolean;
  trendScore: number;
  grade: "A+" | "A" | "B";
}): { signal?: BigBarEmaSignal; skipReason?: string; filterKey?: string } {
  const {
    bars,
    setupIndex,
    confirmIndex,
    detection,
    emaFast,
    emaSlow,
    emaTrend,
    atr,
    adx,
    plusDI,
    minusDI,
    supertrendDir,
    step,
    config,
    freshCrossover,
    trendScore,
    grade,
  } = input;
  const setup = bars[setupIndex]!;
  const confirm = bars[confirmIndex]!;
  const side = detection.side;
  const day = dayOpen(confirm.time);
  const confirmClose = confirm.time + step;

  // Entry window strictly 09:20–14:45 IST
  if (
    confirm.time < day + WINDOW_START_OFFSET ||
    confirmClose > day + WINDOW_END_OFFSET
  ) {
    return {
      filterKey: "window",
      skipReason: "Outside 09:20–14:45 IST window",
    };
  }

  // Must close strictly beyond Big Bar high/low (zero repaint)
  const broke =
    side === 1 ? confirm.close > setup.high : confirm.close < setup.low;
  if (!broke) return {};

  // Strong confirmation candle filter: avoid weak doji/wick rejection breakouts
  if (config.requireStrongConfirm) {
    const cRange = confirm.high - confirm.low;
    const sameDir =
      side === 1 ? confirm.close > confirm.open : confirm.close < confirm.open;
    const oppWick =
      side === 1 ? confirm.high - confirm.close : confirm.close - confirm.low;
    if (!sameDir || (cRange > 0 && oppWick / cRange > 0.35)) {
      return {
        filterKey: "weakConfirm",
        skipReason: "Weak confirmation candle (opposite wick / rejection)",
      };
    }
  }

  const f = emaFast[confirmIndex]!;
  const s = emaSlow[confirmIndex]!;
  const t = emaTrend?.[confirmIndex];
  const a = atr[confirmIndex]!;
  const adxVal = adx?.[confirmIndex];
  const pdi = plusDI?.[confirmIndex];
  const mdi = minusDI?.[confirmIndex];
  const st = supertrendDir?.[confirmIndex];

  if (!Number.isFinite(f) || !Number.isFinite(s)) {
    return { filterKey: "warmup", skipReason: "EMA unavailable on confirm bar" };
  }
  const trendOk =
    side === 1 ? f > s && confirm.close > s : f < s && confirm.close < s;
  if (!trendOk) {
    return {
      filterKey: "trendMismatch",
      skipReason: "Confirmation candle lost EMA 9/15 trend",
    };
  }
  if (config.requireSupertrend && st !== undefined && st !== 0 && st !== side) {
    return {
      filterKey: "supertrend",
      skipReason: "Confirmation candle lost Supertrend alignment",
    };
  }

  const entry = round2(confirm.close);
  const bbSl = side === 1 ? setup.low : setup.high;
  const emaSl = s;

  const isValidSl = (candidate: number) =>
    Number.isFinite(candidate) &&
    candidate > 0 &&
    side * (entry - candidate) > 0;

  let stop = NaN;
  let slSource: "bigbar" | "ema15" | "premium" = "bigbar";
  let target = NaN;
  let risk = NaN;
  let riskPct = NaN;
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
    slSource = "premium";
    risk = round2(mapped.spotSlPoints);
    riskPct = risk / entry;
    rewardRatio = mapped.rewardRatio;
    premiumSl = config.premiumSlPoints;
    premiumTarget = config.premiumTargetPoints;
    optionDelta = mapped.delta;
    if (!isValidSl(stop) || target <= 0 || risk <= 0) {
      return { filterKey: "riskCap", skipReason: "Invalid scalp SL/Target" };
    }
  } else {
    if (config.slType === "bigbar") {
      stop = bbSl;
      slSource = "bigbar";
    } else if (config.slType === "ema15") {
      stop = emaSl;
      slSource = "ema15";
    } else {
      const bbValid = isValidSl(bbSl);
      const emaValid = isValidSl(emaSl);
      if (bbValid && emaValid) {
        if (side === 1) {
          stop = bbSl >= emaSl ? bbSl : emaSl;
          slSource = bbSl >= emaSl ? "bigbar" : "ema15";
        } else {
          stop = bbSl <= emaSl ? bbSl : emaSl;
          slSource = bbSl <= emaSl ? "bigbar" : "ema15";
        }
      } else if (bbValid) {
        stop = bbSl;
        slSource = "bigbar";
      } else if (emaValid) {
        stop = emaSl;
        slSource = "ema15";
      }
    }

    if (!isValidSl(stop)) {
      return { filterKey: "riskCap", skipReason: "Valid protective SL nahi mila" };
    }
    stop = round2(stop);
    risk = round2(Math.abs(entry - stop));
    riskPct = risk / entry;
    if (risk <= 0 || riskPct > config.maxRiskPct) {
      return {
        filterKey: "riskCap",
        skipReason: `Risk zyada (${(riskPct * 100).toFixed(2)}% > ${(config.maxRiskPct * 100).toFixed(2)}%)`,
      };
    }

    target = round2(entry + side * risk * config.rewardRatio);
    if (target <= 0) {
      return { filterKey: "riskCap", skipReason: "Invalid target price" };
    }
  }

  const tags: string[] = [];
  if (config.scalpMode) tags.push(`SCALP ${config.premiumSlPoints}/${config.premiumTargetPoints}p`);
  if (detection.highConviction)
    tags.push(`HC:${detection.brokenLevels.join("/")}`);
  if (freshCrossover) tags.push("FRESH CROSS");
  if (adxVal !== undefined && Number.isFinite(adxVal) && adxVal >= 25)
    tags.push(`ADX ${adxVal.toFixed(0)}`);
  tags.push(grade);

  const signal: BigBarEmaSignal = {
    id: `bigbar-ema-${setup.time}-${confirmClose}`,
    strategy: "Big Bar",
    day,
    side,
    setupTime: setup.time,
    setupBar: setup,
    entryBarTime: confirm.time,
    confirmed: confirmClose,
    entry,
    stop,
    target,
    slSource,
    ...(premiumSl !== undefined ? { premiumSl } : {}),
    ...(premiumTarget !== undefined ? { premiumTarget } : {}),
    ...(optionDelta !== undefined ? { optionDelta } : {}),
    risk,
    riskPct,
    rewardRatio,
    emaFast: round2(f),
    emaSlow: round2(s),
    ...(t !== undefined && Number.isFinite(t) ? { emaTrend: round2(t) } : {}),
    atr: Number.isFinite(a) ? round2(a) : 0,
    ...(adxVal !== undefined && Number.isFinite(adxVal)
      ? { adx: round2(adxVal) }
      : {}),
    ...(pdi !== undefined && Number.isFinite(pdi) ? { plusDI: round2(pdi) } : {}),
    ...(mdi !== undefined && Number.isFinite(mdi) ? { minusDI: round2(mdi) } : {}),
    ...(st !== undefined ? { supertrendDir: st } : {}),
    highConviction: detection.highConviction,
    brokenLevels: detection.brokenLevels,
    freshCrossover,
    trendScore,
    grade,
    tags,
    settlement: { outcome: "active", trailedToBreakeven: false },
  };
  const settled = settleBigBarEmaTrade(
    signal,
    bars,
    confirmIndex + 1,
    step,
    config,
  );
  if (config.scalpMode && settled.points !== undefined) {
    const premPts = round2(settled.points * (optionDelta ?? config.optionDelta));
    const qty = config.lotSize * config.lots;
    const grossInr = round2(premPts * qty);
    const netInr = round2(grossInr - config.roundTripFee);
    settled.premiumPoints = premPts;
    settled.grossInr = grossInr;
    settled.netInr = netInr;
  }
  signal.settlement = settled;
  return { signal };
}

// ---------------------------------------------------------------------------
// 5. Full Strategy Engine & Backtest Summary
// ---------------------------------------------------------------------------

export function mergeFilterStats(
  ...maps: readonly (Record<string, number> | undefined)[]
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of maps) {
    if (!m) continue;
    for (const [k, v] of Object.entries(m)) {
      out[k] = (out[k] ?? 0) + v;
    }
  }
  return out;
}

export function summarizeBigBarEmaBacktest(
  signals: readonly BigBarEmaSignal[],
  filterStats?: Record<string, number>,
): BigBarEmaSummary {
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

  for (const s of resolved) {
    const pts = s.settlement.points!;
    equity += pts;
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDrawdown) maxDrawdown = dd;
    if (pts > 0) {
      wins++;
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
  const scalpRows = resolved.filter((s) => s.settlement.premiumPoints !== undefined);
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

/**
 * High-Accuracy Big Bar + 9/15 EMA + EMA 50 + ADX(14) + Supertrend(10,3).
 * - Zero repaint: sirf closed candles use karta hai.
 * - Precision defaults: max 2 trades/day, minGrade A, stop-after-SL, strong confirm.
 */
export function runBigBarEmaStrategy(
  rawBars: readonly Candle[],
  step = 300,
  inputConfig: Partial<BigBarEmaConfig> = {},
  levelOverrides?: KeyLevels,
): BigBarEmaResult {
  const config = bigBarEmaConfigSchema.parse({
    ...defaultBigBarEmaConfig,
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

  const setups: BigBarEmaSetup[] = [];
  const signals: BigBarEmaSignal[] = [];
  const filterStats: Record<string, number> = {};
  const bump = (key: string) => {
    filterStats[key] = (filterStats[key] ?? 0) + 1;
  };

  let currentDay = -1;
  let daySignalCount = 0;
  let dayHadLoss = false;
  let dayHadWin = false;
  const lastSignalIndexBySide: Record<1 | -1, number> = { 1: -999, [-1]: -999 };
  let activeTradeEntryTime = -1;
  let activeTradeExitTime = -1;
  let lastTradeLossTime = Number.MAX_SAFE_INTEGER;
  let lastTradeWinTime = Number.MAX_SAFE_INTEGER;

  for (let i = config.avgBodyLookback; i < bars.length; i++) {
    const bar = bars[i]!;
    const day = dayOpen(bar.time);
    if (day !== currentDay) {
      currentDay = day;
      daySignalCount = 0;
      dayHadLoss = false;
      dayHadWin = false;
      lastSignalIndexBySide[1] = -999;
      lastSignalIndexBySide[-1] = -999;
      activeTradeEntryTime = -1;
      activeTradeExitTime = -1;
      lastTradeLossTime = Number.MAX_SAFE_INTEGER;
      lastTradeWinTime = Number.MAX_SAFE_INTEGER;
    }

    const prev = bars[i - 1]!;
    const sameDayGap = dayOpen(prev.time) === day && prev.time + step !== bar.time;
    if (sameDayGap) continue;

    // Never signal on first 5m candle (09:15) or after 14:45 IST
    if (
      bar.time < day + WINDOW_START_OFFSET ||
      bar.time + step >= day + WINDOW_END_OFFSET
    )
      continue;

    const levels = resolveKeyLevels(bars, i, step, levelOverrides);
    const detection = detectBigBar(bars, i, atr, config, levels);
    if (!detection) continue;

    const side = detection.side;
    const f = emaFast[i]!;
    const s = emaSlow[i]!;
    const t = emaTrend[i]!;
    const a = atr[i]!;
    const adxVal = adx[i]!;
    const st = supertrendDir[i] ?? 0;

    // Optional lunch-hour chop skip (11:45–13:15 IST)
    if (
      config.skipLunchChop &&
      bar.time >= day + LUNCH_START_OFFSET &&
      bar.time < day + LUNCH_END_OFFSET
    ) {
      bump("lunch");
      setups.push({
        id: `bb-${bar.time}`,
        day,
        setupTime: bar.time,
        setupClose: bar.time + step,
        side,
        status: "skipped",
        filterKey: "lunch",
        reason: "Lunch-hour chop window (11:45–13:15 IST)",
        bar,
        bodyPercent: round2(detection.bodyRatio * 100),
        bodyMultiple: round2(detection.bodyMultiple),
        atrMultiple: round2(detection.atrMultiple),
        emaFast: Number.isFinite(f) ? round2(f) : NaN,
        emaSlow: Number.isFinite(s) ? round2(s) : NaN,
        ...(Number.isFinite(t) ? { emaTrend: round2(t) } : {}),
        atr: Number.isFinite(a) ? round2(a) : NaN,
        ...(Number.isFinite(adxVal) ? { adx: round2(adxVal) } : {}),
        supertrendDir: st,
        highConviction: detection.highConviction,
        brokenLevels: detection.brokenLevels,
        freshCrossover: false,
        trendScore: 0,
        grade: "B",
      });
      continue;
    }

    const trend = checkTrendAlignment(
      bar,
      side,
      i,
      emaFast,
      emaSlow,
      emaTrend,
      atr,
      adx,
      plusDI,
      minusDI,
      supertrendDir,
      config,
    );
    const exhausted =
      config.skipExhaustion && isExhaustedRun(bars, i, side, detection.avgBody);
    const freshCrossover = hasFreshCrossover(
      emaFast,
      emaSlow,
      i,
      side,
      config.crossoverLookback,
    );
    const { score, grade } = computeTrendScore({
      emaGapPct: trend.emaGapPct,
      slopeAligned: trend.slopeAligned,
      emaTrendAligned: trend.emaTrendAligned,
      supertrendAligned: trend.supertrendAligned,
      adxVal: trend.adxVal,
      adxRising: trend.adxRising,
      springboardNearEma: trend.springboardNearEma,
      highConviction: detection.highConviction,
      freshCrossover,
      bodyRatio: detection.bodyRatio,
      bodyMultiple: detection.bodyMultiple,
      atrMultiple: detection.atrMultiple,
    });

    const baseSetup: BigBarEmaSetup = {
      id: `bb-${bar.time}`,
      day,
      setupTime: bar.time,
      setupClose: bar.time + step,
      side,
      status: "skipped",
      bar,
      bodyPercent: round2(detection.bodyRatio * 100),
      bodyMultiple: round2(detection.bodyMultiple),
      atrMultiple: round2(detection.atrMultiple),
      emaFast: Number.isFinite(f) ? round2(f) : NaN,
      emaSlow: Number.isFinite(s) ? round2(s) : NaN,
      ...(Number.isFinite(t) ? { emaTrend: round2(t) } : {}),
      atr: Number.isFinite(a) ? round2(a) : NaN,
      ...(Number.isFinite(adxVal) ? { adx: round2(adxVal) } : {}),
      supertrendDir: st,
      highConviction: detection.highConviction,
      brokenLevels: detection.brokenLevels,
      freshCrossover,
      trendScore: score,
      grade,
    };

    if (!trend.ok) {
      baseSetup.reason = trend.reason;
      baseSetup.filterKey = trend.filterKey;
      if (trend.filterKey) bump(trend.filterKey);
      setups.push(baseSetup);
      continue;
    }
    if (exhausted) {
      baseSetup.reason =
        "Exhaustion run (3+ consecutive big candles already done)";
      baseSetup.filterKey = "exhaustion";
      bump("exhaustion");
      setups.push(baseSetup);
      continue;
    }
    if (GRADE_RANK[grade] < GRADE_RANK[config.minGrade]) {
      baseSetup.reason = `Grade ${grade} < min ${config.minGrade} (low conviction skipped)`;
      baseSetup.filterKey = "grade";
      bump("grade");
      setups.push(baseSetup);
      continue;
    }
    if (daySignalCount >= config.maxSignalsPerDay) {
      baseSetup.reason = `Daily limit reached (${config.maxSignalsPerDay}/day)`;
      baseSetup.filterKey = "dailyLimit";
      bump("dailyLimit");
      setups.push(baseSetup);
      continue;
    }

    let confirmed = false;
    let skipReason: string | undefined;
    let skipKey: string | undefined;
    let invalid = false;
    let sawNext = false;

    for (let k = 1; k <= config.breakoutWindow; k++) {
      const idx = i + k;
      if (idx >= bars.length) break;
      const cand = bars[idx]!;
      const prevCand = bars[idx - 1]!;
      if (dayOpen(cand.time) !== day || cand.time !== prevCand.time + step) break;
      sawNext = true;

      if (config.stopDayAfterLoss && dayHadLoss && cand.time >= lastTradeLossTime) {
        skipReason = "Stopped for day after SL (anti-whipsaw rule)";
        skipKey = "stopAfterLoss";
        break;
      }
      if (config.stopDayAfterWin && dayHadWin && cand.time >= lastTradeWinTime) {
        skipReason = "Done for day after winning trade (protect profit)";
        skipKey = "stopAfterWin";
        break;
      }

      if (idx - lastSignalIndexBySide[side] < config.sameDirectionCooldown) {
        skipReason = `Cooldown (${config.sameDirectionCooldown} bars same direction)`;
        skipKey = "cooldown";
        continue;
      }

      if (
        activeTradeExitTime > 0 &&
        cand.time >= activeTradeEntryTime &&
        cand.time <= activeTradeExitTime
      ) {
        skipReason = "Previous Big Bar trade active";
        skipKey = "activeTrade";
        continue;
      }

      if (
        (side === 1 && cand.close < bar.low) ||
        (side === -1 && cand.close > bar.high)
      ) {
        invalid = true;
        skipReason = "Setup invalidated (opposite extreme broken)";
        skipKey = "expired";
        break;
      }

      const generated = generateSignal({
        bars,
        setupIndex: i,
        confirmIndex: idx,
        detection,
        emaFast,
        emaSlow,
        emaTrend,
        atr,
        adx,
        plusDI,
        minusDI,
        supertrendDir,
        step,
        config,
        freshCrossover,
        trendScore: score,
        grade,
      });

      if (generated.signal) {
        baseSetup.status = "confirmed";
        baseSetup.confirmedTime = generated.signal.confirmed;
        signals.push(generated.signal);
        daySignalCount++;
        lastSignalIndexBySide[side] = idx;
        activeTradeEntryTime = cand.time;
        activeTradeExitTime =
          generated.signal.settlement.exitTime ?? Number.MAX_SAFE_INTEGER;
        if (generated.signal.settlement.outcome === "stop") {
          dayHadLoss = true;
          lastTradeLossTime = Math.min(
            lastTradeLossTime,
            generated.signal.settlement.exitTime ?? cand.time,
          );
        }
        if (
          generated.signal.settlement.points !== undefined &&
          generated.signal.settlement.points > 0
        ) {
          dayHadWin = true;
          lastTradeWinTime = Math.min(
            lastTradeWinTime,
            generated.signal.settlement.exitTime ?? cand.time,
          );
        }
        confirmed = true;
        break;
      }
      if (generated.skipReason) {
        skipReason = generated.skipReason;
        skipKey = generated.filterKey;
        if (generated.filterKey === "weakConfirm") continue;
        break;
      }
    }

    if (!confirmed) {
      if (invalid || i + config.breakoutWindow < bars.length || skipReason) {
        baseSetup.status = skipReason && !invalid ? "skipped" : "expired";
        baseSetup.filterKey = skipKey ?? "expired";
        baseSetup.reason =
          skipReason ??
          `No breakout close in ${config.breakoutWindow} candles (cancelled)`;
        bump(baseSetup.filterKey);
      } else {
        baseSetup.status = "pending";
        baseSetup.reason = sawNext
          ? "Awaiting breakout close"
          : "Awaiting next candle close";
      }
    }
    setups.push(baseSetup);
  }

  return {
    emaFast,
    emaSlow,
    emaTrend,
    atr,
    adx,
    plusDI,
    minusDI,
    supertrendLine,
    supertrendDir,
    setups,
    signals,
    filterStats,
    summary: summarizeBigBarEmaBacktest(signals, filterStats),
  };
}

// ---------------------------------------------------------------------------
// 6. Pure Drawing Pipeline (Reuses TradeVision AI syncLayer Mark format)
// ---------------------------------------------------------------------------

export function drawSignal(
  signal: BigBarEmaSignal,
  lastVisibleTime: number,
  step = 300,
): Mark[] {
  const marks: Mark[] = [];
  const up = signal.side === 1;
  const setupColor = up ? "#16a34a" : "#dc2626";
  const bb = signal.setupBar;
  const pad = Math.max((bb.high - bb.low) * 0.25, bb.close * 0.00025);

  marks.push({
    group: "bigbar",
    shape: "rectangle",
    text: "BIG BAR",
    color: setupColor,
    direction: up ? "bullish" : "bearish",
    points: [
      { time: bb.time, price: round2(bb.low) },
      { time: bb.time + step, price: round2(bb.high) },
    ],
  });

  const badge = [
    "BIG BAR",
    signal.grade,
    signal.highConviction ? "★HC" : "",
    signal.freshCrossover ? "FRESH" : "",
  ]
    .filter(Boolean)
    .join(" ");
  marks.push({
    group: "bigbar",
    shape: "text",
    text: badge,
    color: setupColor,
    points: [
      {
        time: bb.time,
        price: round2(up ? bb.high + pad : Math.max(0.01, bb.low - pad)),
      },
    ],
  });

  const entryLabel = `${up ? "BUY" : "SELL"} ${signal.entry.toFixed(2)}`;
  marks.push({
    group: "bigbar",
    shape: up ? "arrow_up" : "arrow_down",
    text: entryLabel,
    color: up ? "#16a34a" : "#dc2626",
    points: [{ time: signal.entryBarTime, price: signal.entry }],
  });

  const lineEnd = Math.max(
    signal.entryBarTime + step,
    signal.settlement.exitTime ?? lastVisibleTime,
  );
  if (lineEnd > signal.entryBarTime) {
    marks.push({
      group: "bigbar",
      shape: "trend_line",
      text:
        signal.slSource === "premium" && signal.premiumSl !== undefined
          ? `SL ${signal.stop.toFixed(2)} (-${signal.premiumSl}p prem)`
          : `SL ${signal.stop.toFixed(2)}`,
      color: "#dc2626",
      dashed: true,
      extendRight: signal.settlement.outcome === "active",
      points: [
        { time: signal.entryBarTime, price: signal.stop },
        { time: lineEnd, price: signal.stop },
      ],
    });
    marks.push({
      group: "bigbar",
      shape: "trend_line",
      text:
        signal.slSource === "premium" && signal.premiumTarget !== undefined
          ? `TGT ${signal.target.toFixed(2)} (+${signal.premiumTarget}p prem)`
          : `TGT ${signal.target.toFixed(2)}`,
      color: "#16a34a",
      dashed: true,
      extendRight: signal.settlement.outcome === "active",
      points: [
        { time: signal.entryBarTime, price: signal.target },
        { time: lineEnd, price: signal.target },
      ],
    });
  }

  if (
    signal.settlement.trailedToBreakeven &&
    signal.settlement.trailTime !== undefined &&
    signal.settlement.outcome === "active"
  ) {
    marks.push({
      group: "bigbar",
      shape: "text",
      text: "SL→BE",
      color: "#d97706",
      points: [{ time: signal.settlement.trailTime, price: signal.entry }],
    });
  }

  const outcome = signal.settlement.outcome;
  if (outcome !== "active" && signal.settlement.exitTime !== undefined) {
    const label =
      outcome === "target"
        ? "Target Hit"
        : outcome === "stop"
          ? "SL Hit"
          : outcome === "breakeven"
            ? "BE Hit"
            : outcome === "expired"
              ? "EOD Exit"
              : "Ambiguous";
    const color =
      outcome === "target"
        ? "#16a34a"
        : outcome === "stop"
          ? "#dc2626"
          : "#d97706";
    marks.push({
      group: "bigbar",
      shape: "text",
      text: label,
      color,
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

export function buildBigBarEmaMarks(
  bars: readonly Candle[],
  result: BigBarEmaResult,
  viewFrom: number,
  viewTo: number,
  step = 300,
  config: Pick<
    BigBarEmaConfig,
    "emaFastPeriod" | "emaSlowPeriod" | "emaTrendPeriod" | "requireEmaTrend"
  > = defaultBigBarEmaConfig,
): Mark[] {
  const marks: Mark[] = [];
  const lastBar = bars.at(-1);
  if (!lastBar) return marks;
  const activeDay = dayOpen(lastBar.time);
  const lastVisibleTime = Math.min(lastBar.time, viewTo);

  const emaDefs: [readonly number[], string, string][] = [
    [result.emaFast, `EMA ${config.emaFastPeriod}`, "#2563eb"],
    [result.emaSlow, `EMA ${config.emaSlowPeriod}`, "#f97316"],
  ];
  if (config.requireEmaTrend) {
    emaDefs.push([result.emaTrend, `EMA ${config.emaTrendPeriod}`, "#64748b"]);
  }

  for (const [series, text, color] of emaDefs) {
    const pts: { time: number; price: number }[] = [];
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i]!;
      const v = series[i]!;
      if (b.time < viewFrom || b.time > viewTo || !Number.isFinite(v)) continue;
      pts.push({ time: b.time, price: round2(v) });
    }
    for (let i = 0; i + 1 < pts.length; i += 200) {
      marks.push({
        group: "bigbar",
        shape: "path",
        text,
        color,
        points: pts.slice(i, i + 201),
      });
    }
  }

  for (const signal of result.signals) {
    if (signal.day !== activeDay) continue;
    if (signal.setupTime < viewFrom && signal.entryBarTime < viewFrom) continue;
    marks.push(...drawSignal(signal, lastVisibleTime, step));
  }

  for (const setup of result.setups) {
    if (setup.day !== activeDay || setup.setupTime < viewFrom) continue;
    if (setup.status === "pending") {
      const up = setup.side === 1;
      marks.push({
        group: "bigbar",
        shape: "rectangle",
        text: "BIG BAR?",
        color: up ? "#16a34a" : "#dc2626",
        direction: up ? "bullish" : "bearish",
        points: [
          { time: setup.setupTime, price: round2(setup.bar.low) },
          { time: setup.setupTime + step, price: round2(setup.bar.high) },
        ],
      });
      marks.push({
        group: "bigbar",
        shape: "text",
        text: `BIG BAR? ${setup.grade}`,
        color: "#d97706",
        points: [
          {
            time: setup.setupTime,
            price: round2(up ? setup.bar.high : setup.bar.low),
          },
        ],
      });
    }
  }

  return marks;
}

// ---------------------------------------------------------------------------
// 7. Signal Log Formatting & Stateful Controller Wrapper
// ---------------------------------------------------------------------------

export function formatBigBarEmaLog(s: BigBarEmaSignal): string {
  const dir = s.side === 1 ? "BUY" : "SELL";
  const exit =
    s.settlement.outcome === "active"
      ? s.settlement.trailedToBreakeven
        ? "ACTIVE (SL→BE)"
        : "ACTIVE"
      : `${s.settlement.outcome.toUpperCase()} (${s.settlement.points !== undefined && s.settlement.points >= 0 ? "+" : ""}${s.settlement.points?.toFixed(2) ?? "—"})`;
  return `${formatIst(s.confirmed)} IST · ${dir} ${s.entry.toFixed(2)} · SL ${s.stop.toFixed(2)} (${s.slSource}) · TGT ${s.target.toFixed(2)} · 1:${s.rewardRatio}${s.adx !== undefined ? ` · ADX ${s.adx.toFixed(0)}` : ""} · ${s.grade}${s.highConviction ? " ★HC" : ""}${s.freshCrossover ? " FRESH" : ""} · ${exit}`;
}

export type BigBarEmaController = {
  start: () => void;
  stop: () => void;
  clear: () => void;
  isRunning: () => boolean;
  onNewCandle: (
    candle: Candle,
    levels?: KeyLevels,
  ) => {
    signals: BigBarEmaSignal[];
    newSignal?: BigBarEmaSignal;
    marks: Mark[];
    dayCleared: boolean;
  };
  getLogs: () => string[];
  getResult: () => BigBarEmaResult | undefined;
};

export function createBigBarEmaController(
  step = 300,
  inputConfig: Partial<BigBarEmaConfig> = {},
): BigBarEmaController {
  const config = bigBarEmaConfigSchema.parse({
    ...defaultBigBarEmaConfig,
    ...inputConfig,
  });
  let running = false;
  let bars: Candle[] = [];
  let activeDay: number | undefined;
  let lastResult: BigBarEmaResult | undefined;
  const seenIds = new Set<string>();
  const logs: string[] = [];

  return {
    start() {
      running = true;
    },
    stop() {
      running = false;
    },
    clear() {
      bars = [];
      activeDay = undefined;
      lastResult = undefined;
      seenIds.clear();
      logs.length = 0;
    },
    isRunning() {
      return running;
    },
    onNewCandle(candle: Candle, levels?: KeyLevels) {
      if (!running) {
        return { signals: [], marks: [], dayCleared: false };
      }
      const d = dayOpen(candle.time);
      const dayCleared = activeDay !== undefined && d !== activeDay;
      activeDay = d;

      const idx = bars.findIndex((b) => b.time === candle.time);
      if (idx >= 0) bars[idx] = candle;
      else bars.push(candle);
      if (bars.length > 1000) bars = bars.slice(-1000);

      lastResult = runBigBarEmaStrategy(bars, step, config, levels);
      let newSignal: BigBarEmaSignal | undefined;
      for (const s of lastResult.signals) {
        if (seenIds.has(s.id)) continue;
        seenIds.add(s.id);
        logs.push(formatBigBarEmaLog(s));
        newSignal = s;
      }

      const todayStart =
        bars.find((b) => dayOpen(b.time) === d)?.time ?? candle.time;
      const marks = buildBigBarEmaMarks(
        bars,
        lastResult,
        todayStart,
        candle.time,
        step,
        config,
      );
      return { signals: lastResult.signals, newSignal, marks, dayCleared };
    },
    getLogs() {
      return [...logs];
    },
    getResult() {
      return lastResult;
    },
  };
}
