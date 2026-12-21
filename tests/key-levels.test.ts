import { describe, expect, it } from "vitest";
import type { Candle } from "../src/shared/chart-strategies";
import { dateOpen } from "../src/shared/research/toolbar-backtest";
import {
  detectPdhPdlSweep,
  findSuperLevelConfluence,
  nearestPsychLevels,
  psychStepForPrice,
} from "../src/shared/research/key-levels";
import {
  buildOrbProMarks,
  defaultOrbProConfig,
  runOrbProStrategy,
} from "../src/shared/research/orb-pro";

type BarTuple = [number, number, number, number];
function makeBars(dayStart: number, tuples: readonly BarTuple[]): Candle[] {
  return tuples.map(([open, high, low, close], i) => ({
    time: dayStart + i * 300,
    open,
    high,
    low,
    close,
  }));
}

function makePriorDay(dayStart: number, pdl: number, pdh: number, pdc: number): Candle[] {
  const count = 75;
  const out: Candle[] = [];
  for (let i = 0; i < count; i++) {
    const close = i === count - 1 ? pdc : (pdl + pdh) / 2;
    const high = i === 10 ? pdh : Math.max(close + 5, close);
    const low = i === 20 ? pdl : Math.min(close - 5, close);
    out.push({
      time: dayStart + i * 300,
      open: close - 2,
      high,
      low,
      close,
    });
  }
  return out;
}

const relaxed = {
  ...defaultOrbProConfig,
  requireEmaAlignment: false,
  requireEmaSlope: false,
  requireEmaTrend: false,
  requireDiAlignment: false,
  requireSupertrend: false,
  minAdx: 0,
  maxAdx: 0,
  minRangeAtr: 0,
  maxRangeAtr: 15,
  minRangePct: 0,
  maxRangePct: 0.05,
  skipGapExhaustion: false,
  skipLunchChop: false,
  skipExhaustedBreakout: false,
  skipExtendedFromOrb: false,
  requireBreakoutMarginPct: 0,
  requireHtfTrend: false,
  requireReversalSweep: false,
  skipLateFirstTrade: false,
  minGrade: "B" as const,
  maxSignalsPerDay: 5,
  sameDirectionCooldown: 0,
  stopDayAfterLoss: false,
  stopDayAfterWin: false,
};

describe("psychological round-number helpers", () => {
  it("picks institutional steps per Indian index scale", () => {
    expect(psychStepForPrice(24500)).toEqual({ major: 500, minor: 100 }); // NIFTY
    expect(psychStepForPrice(52400)).toEqual({ major: 500, minor: 100 }); // BANKNIFTY
    expect(psychStepForPrice(80200)).toEqual({ major: 1000, minor: 500 }); // SENSEX
    expect(psychStepForPrice(12100)).toEqual({ major: 250, minor: 100 }); // MIDCPNIFTY
    expect(psychStepForPrice(1250)).toEqual({ major: 100, minor: 50 }); // Equity
  });

  it("returns nearest major psych levels bracketing price", () => {
    const nifty = nearestPsychLevels(24620, 1).map((l) => l.price);
    expect(nifty).toEqual([24000, 24500, 25000]);

    const sensex = nearestPsychLevels(80300, 1).map((l) => l.price);
    expect(sensex).toEqual([79000, 80000, 81000]);
  });
});

describe("findSuperLevelConfluence", () => {
  it("flags ★SUPER when PDH/PDL and major psych round number overlap", () => {
    const match = findSuperLevelConfluence({
      price: 24510,
      side: 1,
      rangeHigh: 24504,
      rangeLow: 24440,
      pdh: 24505,
      pdl: 24320,
      tolerancePts: 20,
    });
    expect(match.isSuperLevel).toBe(true);
    expect(match.psychHit?.price).toBe(24500);
    expect(match.confluence).toContain("PSYCH 24500");
    expect(match.confluence).toContain("★SUPER");
    expect(match.scoreBoost).toBe(18);
  });

  it("does not flag ★SUPER in mid-air away from PDH/PDL and psych levels", () => {
    const match = findSuperLevelConfluence({
      price: 24250,
      side: 1,
      rangeHigh: 24240,
      rangeLow: 24180,
      pdh: 24600,
      pdl: 24000,
      tolerancePts: 20,
    });
    expect(match.isSuperLevel).toBe(false);
    expect(match.psychHit).toBeUndefined();
    expect(match.scoreBoost).toBe(0);
  });
});

describe("detectPdhPdlSweep", () => {
  it("detects strict bearish PDH sweep and bullish PDL sweep", () => {
    expect(
      detectPdhPdlSweep({
        bar: { time: 1, open: 24495, high: 24520, low: 24472, close: 24475 },
        pdh: 24500,
        pdl: 24200,
      }),
    ).toBe(-1);

    expect(
      detectPdhPdlSweep({
        bar: { time: 2, open: 24205, high: 24228, low: 24182, close: 24225 },
        pdh: 24500,
        pdl: 24200,
      }),
    ).toBe(1);

    // Did not poke above PDH -> no sweep
    expect(
      detectPdhPdlSweep({
        bar: { time: 3, open: 24495, high: 24499, low: 24470, close: 24472 },
        pdh: 24500,
        pdl: 24200,
      }),
    ).toBe(0);
  });
});

describe("ORB Pro Step 1 integration", () => {
  const day1 = dateOpen("2025-01-01");
  const day2 = dateOpen("2025-01-02");

  it("blocks failed-breakout reversals when disableFailedBreakoutRev is enabled", () => {
    const bars = makeBars(day2, [
      [24000, 24020, 23980, 24010],
      [24010, 24015, 23990, 24005],
      [24005, 24018, 23995, 24012],
      [24015, 24025, 24014, 24023], // watch created (breakout disabled)
      [24023, 24024, 24007, 24009], // fails back inside
    ]);
    const res = runOrbProStrategy(bars, 300, {
      ...relaxed,
      maxRiskPct: 0.02,
      enableBreakout: false,
      enableRetest: false,
      enableMomentum: false,
      enableReversal: true,
      disableFailedBreakoutRev: true,
    });
    expect(res.signals).toHaveLength(0);
    expect(res.filterStats.failedBreakoutSkipped).toBe(1);
  });

  it("triggers PDH/PDL liquidity sweep, respects requireSuperLevel, and plots key levels", () => {
    const bars = [
      ...makePriorDay(day1, 24200, 24500, 24410),
      ...makeBars(day2, [
        [24420, 24460, 24400, 24440],
        [24440, 24465, 24410, 24450],
        [24450, 24462, 24420, 24445],
        // Sweeps strictly above PDH 24500 & PSYCH 24500 -> closes strongly below 24500
        [24498, 24518, 24472, 24475], // body 23 / range 46 = 50% >= 45%
      ]),
    ];

    const res = runOrbProStrategy(bars, 300, {
      ...relaxed,
      maxRiskPct: 0.02,
      enableBreakout: false,
      enableRetest: false,
      enableMomentum: false,
      enableReversal: false,
      enablePdhPdlSweep: true,
      enablePsychConfluence: true,
      requireSuperLevel: true,
    });
    expect(res.signals).toHaveLength(1);
    expect(res.signals[0]).toMatchObject({
      strategy: "15m ORB Reversal",
      side: -1,
    });
    expect(res.signals[0]?.confluence).toContain("★SUPER");
    expect(res.signals[0]?.confluence).toContain("PSYCH 24500");

    const marks = buildOrbProMarks(bars, res, day2, day2 + 4 * 300, 300, true);
    expect(marks.some((m) => m.text.startsWith("PDH "))).toBe(true);
    expect(marks.some((m) => m.text.startsWith("PDL "))).toBe(true);
    expect(marks.some((m) => m.text.startsWith("PSYCH 24500"))).toBe(true);
  });
});
