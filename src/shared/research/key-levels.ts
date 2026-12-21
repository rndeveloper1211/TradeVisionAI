import type { Candle } from "../chart-strategies";

export type PsychLevel = {
  price: number;
  kind: "major" | "minor";
  label: string;
};

/**
 * Returns institutional major/minor round-number increments for Indian indices.
 */
export function psychStepForPrice(price: number): {
  major: number;
  minor: number;
} {
  if (price >= 60000) return { major: 1000, minor: 500 }; // SENSEX / BANKEX
  if (price >= 40000) return { major: 500, minor: 100 }; // BANKNIFTY
  if (price >= 15000) return { major: 500, minor: 100 }; // NIFTY 50 / FINNIFTY
  if (price >= 5000) return { major: 250, minor: 100 }; // MIDCPNIFTY
  return { major: 100, minor: 50 };
}

/**
 * Returns nearest major psychological round-number levels bracketing `price`.
 */
export function nearestPsychLevels(
  price: number,
  radiusSteps = 1,
): PsychLevel[] {
  if (!Number.isFinite(price) || price <= 0) return [];
  const { major } = psychStepForPrice(price);
  const base = Math.round(price / major) * major;
  const levels: PsychLevel[] = [];
  for (let k = -radiusSteps; k <= radiusSteps; k++) {
    const level = base + k * major;
    if (level <= 0) continue;
    levels.push({
      price: level,
      kind: "major",
      label: `PSYCH ${level}`,
    });
  }
  return levels;
}

export type SuperLevelMatch = {
  confluence: string[];
  psychHit?: PsychLevel;
  nearPdh: boolean;
  nearPdl: boolean;
  isSuperLevel: boolean;
  scoreBoost: number;
};

/**
 * Checks whether a trade / ORB edge overlaps PDH/PDL and/or major Psychological
 * round-number levels (e.g., 24500, 25000). Two or more institutional anchors
 * within `tolerancePts` upgrade the zone to a `★SUPER` level.
 */
export function findSuperLevelConfluence(input: {
  price: number;
  side: 1 | -1;
  rangeHigh?: number;
  rangeLow?: number;
  pdh?: number;
  pdl?: number;
  pdc?: number;
  tolerancePts: number;
  barHigh?: number;
  barLow?: number;
  isReversal?: boolean;
  includePsych?: boolean;
}): SuperLevelMatch {
  const {
    price,
    side,
    rangeHigh,
    rangeLow,
    pdh,
    pdl,
    tolerancePts,
    barHigh,
    barLow,
    isReversal = false,
    includePsych = true,
  } = input;
  const tol = Math.max(0.01, tolerancePts);
  const confluence: string[] = [];

  const near = (a: number | undefined, b: number | undefined) =>
    a !== undefined && b !== undefined && Math.abs(a - b) <= tol;

  const anchor = side === 1 ? rangeHigh : rangeLow;
  const nearPdh = near(price, pdh) || near(anchor, pdh) || near(rangeHigh, pdh);
  const nearPdl = near(price, pdl) || near(anchor, pdl) || near(rangeLow, pdl);

  if (side === 1 && pdh !== undefined && price > pdh) {
    confluence.push("Above PDH");
  } else if (side === -1 && pdl !== undefined && price < pdl) {
    confluence.push("Below PDL");
  }
  if (isReversal && side === 1 && pdl !== undefined && barLow !== undefined && barLow <= pdl) {
    confluence.push("PDL Sweep");
  } else if (
    isReversal &&
    side === -1 &&
    pdh !== undefined &&
    barHigh !== undefined &&
    barHigh >= pdh
  ) {
    confluence.push("PDH Sweep");
  }

  let psychHit: PsychLevel | undefined;
  if (includePsych) {
    const candidates = nearestPsychLevels(price, 1);
    psychHit = candidates.find(
      (lvl) =>
        near(price, lvl.price) ||
        near(anchor, lvl.price) ||
        (barLow !== undefined &&
          barHigh !== undefined &&
          barLow <= lvl.price + tol * 0.5 &&
          barHigh >= lvl.price - tol * 0.5),
    );
    if (psychHit) confluence.push(psychHit.label);
  }

  const anchorCount =
    (nearPdh || nearPdl || confluence.some((c) => c.includes("PDH") || c.includes("PDL"))
      ? 1
      : 0) +
    (psychHit ? 1 : 0);

  const isSuperLevel = anchorCount >= 2;
  if (isSuperLevel) confluence.push("★SUPER");

  const scoreBoost = (psychHit ? 8 : 0) + (isSuperLevel ? 10 : 0);

  return {
    confluence,
    psychHit,
    nearPdh,
    nearPdl,
    isSuperLevel,
    scoreBoost,
  };
}

/**
 * Strict zero-lookahead check for a Previous Day High / Low Liquidity Sweep:
 * - Price must strictly poke beyond `PDH` (bearish) or `PDL` (bullish)
 * - Candle must close back inside prior-day range with directional body
 * - Opposite rejection wick must be small (clean rejection close)
 */
export function detectPdhPdlSweep(input: {
  bar: Candle;
  pdh?: number;
  pdl?: number;
  minBodyRatio?: number;
}): 1 | -1 | 0 {
  const { bar, pdh, pdl, minBodyRatio = 0.4 } = input;
  const range = bar.high - bar.low;
  if (range <= 0) return 0;

  // Bearish PDH liquidity sweep (grabbed buy stops above PDH, closed back below)
  if (pdh !== undefined && bar.high > pdh && bar.close < pdh) {
    const body = bar.open - bar.close;
    const upperWick = bar.high - Math.max(bar.open, bar.close);
    const lowerWick = bar.close - bar.low;
    if (
      body > 0 &&
      (body / range >= minBodyRatio || upperWick / range >= 0.4) &&
      lowerWick / range <= 0.35
    ) {
      return -1;
    }
  }

  // Bullish PDL liquidity sweep (grabbed sell stops below PDL, closed back above)
  if (pdl !== undefined && bar.low < pdl && bar.close > pdl) {
    const body = bar.close - bar.open;
    const lowerWick = Math.min(bar.open, bar.close) - bar.low;
    const upperWick = bar.high - bar.close;
    if (
      body > 0 &&
      (body / range >= minBodyRatio || lowerWick / range >= 0.4) &&
      upperWick / range <= 0.35
    ) {
      return 1;
    }
  }

  return 0;
}
