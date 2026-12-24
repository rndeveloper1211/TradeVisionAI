import { describe, expect, it } from "vitest";
import type { Candle } from "../src/shared/chart-strategies";
import { dateOpen } from "../src/shared/research/toolbar-backtest";
import {
  buildOrbProMarks,
  defaultOrbProConfig,
  formatOrbProLog,
  orbProConfigSchema,
  orbProPresets,
  runOrbProStrategy,
  summarizeOrbProBacktest,
} from "../src/shared/research/orb-pro";
import { flashMarks } from "../src/main/browser/flash";

type BarTuple = [number, number, number, number];

function makeBars(
  dayStart: number,
  step: number,
  tuples: readonly BarTuple[],
): Candle[] {
  return tuples.map(([open, high, low, close], i) => ({
    time: dayStart + i * step,
    open,
    high,
    low,
    close,
  }));
}

/**
 * Generates a gentle warmup prior session so EMA 9/15/50, ATR, ADX, and PDH/PDL
 * are all warmed up before the test day opens.
 */
function makeWarmupDay(dayStart: number, base = 24000, step = 300): Candle[] {
  const count = 22500 / step;
  const out: Candle[] = [];
  let price = base;
  for (let i = 0; i < count; i++) {
    const delta = i % 2 === 0 ? 4 : -1;
    const open = price;
    const close = price + delta;
    const high = Math.max(open, close) + 4;
    const low = Math.min(open, close) - 4;
    out.push({ time: dayStart + i * step, open, high, low, close });
    price = close;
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
  trailAtR: 1.0,
  minGrade: "B" as const,
  maxSignalsPerDay: 5,
  sameDirectionCooldown: 0,
  stopDayAfterLoss: false,
  stopDayAfterWin: false,
};

describe("orbProConfigSchema", () => {
  it("parses defaults and rejects inverted period/threshold ranges", () => {
    expect(defaultOrbProConfig.rangeMinutes).toBe(15);
    expect(defaultOrbProConfig.enableBreakout).toBe(true);
    expect(defaultOrbProConfig.enableRetest).toBe(true);
    expect(defaultOrbProConfig.enableMomentum).toBe(true);
    expect(defaultOrbProConfig.enableReversal).toBe(true);

    expect(
      orbProConfigSchema.safeParse({ emaFastPeriod: 20, emaSlowPeriod: 15 })
        .success,
    ).toBe(false);
    expect(
      orbProConfigSchema.safeParse({ minAdx: 40, maxAdx: 20 }).success,
    ).toBe(false);
    expect(
      orbProConfigSchema.safeParse({ minRangeAtr: 4, maxRangeAtr: 2 }).success,
    ).toBe(false);
    expect(
      orbProConfigSchema.safeParse({ minRangePct: 0.01, maxRangePct: 0.005 })
        .success,
    ).toBe(false);
  });

  it("validates every preset cleanly against the strict schema", () => {
    for (const preset of Object.values(orbProPresets)) {
      expect(
        orbProConfigSchema.safeParse({
          ...defaultOrbProConfig,
          ...preset.patch,
        }).success,
      ).toBe(true);
    }
  });
});

describe("runOrbProStrategy opening range filters", () => {
  const day1 = dateOpen("2025-01-01");
  const day2 = dateOpen("2025-01-02");

  it("builds 15m range from three 5m candles and fifteen 1m candles", () => {
    const bars5m = [
      ...makeWarmupDay(day1, 24000, 300),
      ...makeBars(day2, 300, [
        [24100, 24140, 24080, 24120],
        [24120, 24150, 24090, 24130],
        [24130, 24145, 24100, 24110],
        [24110, 24130, 24105, 24120],
      ]),
    ];
    const r5 = runOrbProStrategy(bars5m, 300, relaxed);
    const d2Range = r5.ranges.find((r) => r.day === day2)!;
    expect(d2Range).toMatchObject({
      high: 24150,
      low: 24080,
      mid: 24115,
      width: 70,
      status: "valid",
    });

    const bars1m = makeBars(day2, 60, [
      ...Array.from({ length: 15 }, (_, i): BarTuple => [
        24100 + i,
        i === 4 ? 24160 : 24120,
        i === 9 ? 24070 : 24090,
        24110,
      ]),
      [24110, 24130, 24105, 24120],
    ]);
    const r1 = runOrbProStrategy(bars1m, 60, relaxed);
    expect(r1.ranges[0]).toMatchObject({
      high: 24160,
      low: 24070,
      width: 90,
      status: "valid",
    });
  });

  it("blocks narrow, wide, and gap-exhausted ORB sessions", () => {
    const warmup = makeWarmupDay(day1, 24000, 300);
    // Narrow range: 5 pts / 24110 = 0.02%
    const narrow = [
      ...warmup,
      ...makeBars(day2, 300, [
        [24110, 24112, 24108, 24111],
        [24111, 24113, 24109, 24110],
        [24110, 24112, 24108, 24111],
        [24111, 24125, 24110, 24124],
      ]),
    ];
    const rNarrow = runOrbProStrategy(narrow, 300, {
      ...relaxed,
      minRangePct: 0.001,
    });
    expect(rNarrow.ranges.find((r) => r.day === day2)?.status).toBe("narrow");
    expect(rNarrow.filterStatsByDay[day2]?.rangeTooNarrow).toBe(1);

    // Wide range: 400 pts / 24200 = 1.65%
    const wide = [
      ...warmup,
      ...makeBars(day2, 300, [
        [24100, 24400, 24000, 24200],
        [24200, 24300, 24100, 24250],
        [24250, 24350, 24150, 24300],
        [24300, 24450, 24290, 24440],
      ]),
    ];
    const rWide = runOrbProStrategy(wide, 300, {
      ...relaxed,
      maxRangePct: 0.012,
    });
    expect(rWide.ranges.find((r) => r.day === day2)?.status).toBe("wide");
    expect(rWide.filterStatsByDay[day2]?.rangeTooWide).toBe(1);

    // Gap exhausted (>1.2% above PDC)
    const gap = [
      ...warmup,
      ...makeBars(day2, 300, [
        [24600, 24630, 24590, 24620],
        [24620, 24640, 24600, 24610],
        [24610, 24635, 24595, 24625],
        [24625, 24660, 24620, 24655],
      ]),
    ];
    const rGap = runOrbProStrategy(gap, 300, {
      ...relaxed,
      skipGapExhaustion: true,
      maxGapPct: 0.012,
    });
    expect(rGap.ranges.find((r) => r.day === day2)?.status).toBe(
      "gap-exhausted",
    );
    expect(rGap.filterStatsByDay[day2]?.gapExhausted).toBe(1);
  });
});

describe("runOrbProStrategy setups", () => {
  const day = dateOpen("2025-01-02");

  it("fires Breakout, Retest, Momentum, and Reversal setups", () => {
    // 1. Direct Breakout
    const brk = makeBars(day, 300, [
      [1000, 1020, 980, 1010],
      [1010, 1015, 990, 1005],
      [1005, 1018, 995, 1012],
      [1012, 1032, 1011, 1030], // strong break above 1020
    ]);
    const rBrk = runOrbProStrategy(brk, 300, {
      ...relaxed,
      maxRiskPct: 0.02,
      enableBreakout: true,
      enableRetest: false,
      enableMomentum: false,
      enableReversal: false,
    });
    expect(rBrk.signals[0]).toMatchObject({
      strategy: "15m ORB",
      setupKind: "Breakout",
      side: 1,
      entry: 1030,
    });

    // 2. Retest (breakout disabled so watch persists)
    const ret = makeBars(day, 300, [
      [1000, 1020, 980, 1010],
      [1010, 1015, 990, 1005],
      [1005, 1018, 995, 1012],
      [1015, 1026, 1014, 1024], // watch starts, band = 1018..1022
      [1023, 1034, 1020, 1032], // pulls back into 1020 band, closes strong above
    ]);
    const rRet = runOrbProStrategy(ret, 300, {
      ...relaxed,
      maxRiskPct: 0.02,
      enableBreakout: false,
      enableRetest: true,
      enableMomentum: false,
      enableReversal: false,
    });
    expect(rRet.signals[0]).toMatchObject({
      strategy: "15m ORB",
      setupKind: "Retest",
      side: 1,
      entry: 1032,
    });

    // 3. Momentum continuation (stays above band and clears firstHigh)
    const mom = makeBars(day, 300, [
      [1000, 1020, 980, 1010],
      [1010, 1015, 990, 1005],
      [1005, 1018, 995, 1012],
      [1015, 1026, 1014, 1024], // watch starts, firstHigh = 1026
      [1024, 1036, 1024, 1034], // low 1024 > high+band(1022), close > 1026
    ]);
    const rMom = runOrbProStrategy(mom, 300, {
      ...relaxed,
      maxRiskPct: 0.02,
      enableBreakout: false,
      enableRetest: false,
      enableMomentum: true,
      enableReversal: false,
    });
    expect(rMom.signals[0]).toMatchObject({
      strategy: "15m ORB",
      setupKind: "Momentum",
      side: 1,
      entry: 1034,
    });

    // 4. Trap / Failed Breakout Reversal
    const rev = makeBars(day, 300, [
      [1000, 1020, 980, 1010],
      [1010, 1015, 990, 1005],
      [1005, 1018, 995, 1012],
      [1015, 1025, 1014, 1023], // breaks up above 1020 (watch created)
      [1023, 1024, 1007, 1009], // fails back inside ORB strongly -> SELL reversal (risk 16.8 / 1009 = 1.66% <= 2%)
    ]);
    const rRev = runOrbProStrategy(rev, 300, {
      ...relaxed,
      maxRiskPct: 0.02,
      enableBreakout: false,
      enableRetest: false,
      enableMomentum: false,
      enableReversal: true,
    });
    expect(rRev.signals[0]).toMatchObject({
      strategy: "15m ORB Reversal",
      setupKind: "Reversal",
      side: -1,
      entry: 1009,
    });
  });

  it("has zero lookahead bias (prefix signals match full-session signals)", () => {
    const full = makeBars(day, 300, [
      [1000, 1020, 980, 1010],
      [1010, 1015, 990, 1005],
      [1005, 1018, 995, 1012],
      [1012, 1030, 1011, 1028], // Breakout long
      [1028, 1032, 1010, 1012], // SL hit on this bar
      [1012, 1016, 1002, 1005],
      [1005, 1006, 972, 975], // Breakdown short
      [975, 978, 940, 942], // Target hit
    ]);
    const prefixRes = runOrbProStrategy(full.slice(0, 4), 300, {
      ...relaxed,
      maxRiskPct: 0.02,
      enableBreakout: true,
    });
    const fullRes = runOrbProStrategy(full, 300, {
      ...relaxed,
      maxRiskPct: 0.02,
      enableBreakout: true,
    });
    expect(prefixRes.signals[0]?.id).toBe(fullRes.signals[0]?.id);
    expect(prefixRes.signals[0]?.entry).toBe(fullRes.signals[0]?.entry);
    expect(prefixRes.signals[0]?.stop).toBe(fullRes.signals[0]?.stop);
    expect(prefixRes.signals[0]?.target).toBe(fullRes.signals[0]?.target);
  });

  it("supports Scalp 10/20 premium mapping, partial 1R book, and trailing SL to BE", () => {
    const bars = makeBars(day, 300, [
      [24000, 24040, 23980, 24020],
      [24020, 24035, 23990, 24015],
      [24015, 24038, 24000, 24025],
      [24025, 24060, 24024, 24055], // Buy @ 24055 -> SL 24035 (-20), TGT 24095 (+40)
      [24055, 24080, 24050, 24075], // Hits +1R (24075) -> Trail SL->BE + book 50%
      [24075, 24076, 24052, 24056], // Hits BE (24055) -> remaining 50% exits @ 0
    ]);
    const res = runOrbProStrategy(bars, 300, {
      ...relaxed,
      scalpMode: true,
      premiumSlPoints: 10,
      premiumTargetPoints: 20,
      optionDelta: 0.5,
      lotSize: 65,
      lots: 1,
      roundTripFee: 40,
      partialBookAtOneR: true,
      trailingToBreakeven: true,
      enableBreakout: true,
    });
    const sig = res.signals[0]!;
    expect(sig.slSource).toBe("premium");
    expect(sig.stop).toBe(24035);
    expect(sig.target).toBe(24095);
    expect(sig.settlement.outcome).toBe("breakeven");
    expect(sig.settlement.partialBooked).toBe(true);
    expect(sig.settlement.points).toBe(10); // 50% of 20 + 50% of 0
    expect(sig.settlement.premiumPoints).toBe(5); // 10 * 0.5
    expect(sig.settlement.grossInr).toBe(325); // 5 * 65
    expect(sig.settlement.netInr).toBe(285); // 325 - 40
    expect(res.summary.scalpMode).toBe(true);
    expect(res.summary.totalNetInr).toBe(285);
    expect(formatOrbProLog(sig)).toContain("ORB BREAKOUT BUY");

    const marks = buildOrbProMarks(bars, res, day, day + 6 * 300);
    expect(marks.some((m) => m.shape === "rectangle")).toBe(true);
    expect(marks.some((m) => m.shape === "arrow_up")).toBe(true);
    expect(marks.some((m) => m.text === "1R+BE Win")).toBe(true);

    const summary = summarizeOrbProBacktest(res.signals, res.filterStats);
    expect(summary.bySetup.Breakout.trades).toBe(1);
    expect(summary.bySetup.Breakout.wins).toBe(1);
  });

  it("enforces lunch chop skip and stop-day-after-loss", () => {
    const lunch = makeBars(day, 300, [
      [1000, 1020, 980, 1010],
      [1010, 1015, 990, 1005],
      [1005, 1018, 995, 1012],
      // Fill flat bars until 11:45 IST (index 30 = 150m / 5m)
      ...Array.from({ length: 27 }, (): BarTuple => [1005, 1012, 1000, 1006]),
      [1006, 1035, 1005, 1033], // 11:45 IST breakout inside lunch chop
    ]);
    const rLunch = runOrbProStrategy(lunch, 300, {
      ...relaxed,
      maxRiskPct: 0.02,
      skipLunchChop: true,
      enableBreakout: true,
    });
    expect(rLunch.signals).toHaveLength(0);
    expect(rLunch.filterStats.lunch).toBe(1);

    const lossThenWin = makeBars(day, 300, [
      [1000, 1020, 980, 1010],
      [1010, 1015, 990, 1005],
      [1005, 1018, 995, 1012],
      [1012, 1030, 1011, 1028], // Long @ 1028 (risk 17.8 / 1028 = 1.73% <= 2%)
      [1028, 1029, 1005, 1008], // Hits tight SL -> dayHadLoss = true
      [1008, 1010, 972, 975], // Breakdown short should be blocked
    ]);
    const rStop = runOrbProStrategy(lossThenWin, 300, {
      ...relaxed,
      maxRiskPct: 0.02,
      stopDayAfterLoss: true,
      enableBreakout: true,
      enableReversal: false,
    });
    expect(rStop.signals).toHaveLength(1);
    expect(rStop.signals[0]?.settlement.outcome).toBe("stop");
    expect(rStop.filterStats.stopAfterLoss).toBeGreaterThanOrEqual(1);
  });

  it("integrates with flashMarks when orbPro is enabled", () => {
    const bars = makeBars(day, 300, [
      [24000, 24040, 23980, 24020],
      [24020, 24035, 23990, 24015],
      [24015, 24038, 24000, 24025],
      [24025, 24060, 24024, 24055],
    ]);
    const plan = flashMarks(
      {
        view: {
          symbol: "NIFTY",
          resolution: "5",
          from: day,
          to: day + 4 * 300,
        },
        description: "NIFTY 50",
        rows: bars.map((b) => [b.time, b.open, b.high, b.low, b.close]),
      },
      day + 22500,
      10,
      ["orb"],
            false,
      {
        orbPro: { ...relaxed, enabled: true, maxRiskPct: 0.02 },
      },
    );
    expect(plan.insight.orbProSignals).toHaveLength(1);
    expect(plan.insight.orbProSummary?.totalTrades).toBe(1);
    expect(plan.marks.some((m) => m.text.includes("ORB BRK BUY"))).toBe(true);
  });
});

describe("anti-fakeout loss-reduction filters", () => {
  const day = dateOpen("2025-01-02");

  it("blocks tiny fakeout pokes via requireBreakoutMarginPct", () => {
    const poke = makeBars(day, 300, [
      [24000, 24040, 23980, 24020],
      [24020, 24035, 23990, 24015],
      [24015, 24038, 24000, 24025],
      [24025, 24042, 24024, 24041], // only 1 pt above 24040 (< 0.025% = ~6 pts)
    ]);
    const res = runOrbProStrategy(poke, 300, {
      ...relaxed,
      requireBreakoutMarginPct: 0.00025,
      enableBreakout: true,
    });
    expect(res.signals).toHaveLength(0);
    expect(res.filterStats.weakBreakMargin).toBe(1);
  });

  it("blocks chasing extended moves outside ORB width", () => {
    const chase = makeBars(day, 300, [
      [24000, 24020, 23980, 24010], // width = 40
      [24010, 24018, 23985, 24005],
      [24005, 24015, 23990, 24008],
      [24008, 24070, 24007, 24068], // +48 above 24020 (> 1.0 * 40)
    ]);
    const res = runOrbProStrategy(chase, 300, {
      ...relaxed,
      skipExtendedFromOrb: true,
      maxChaseRangeMultiple: 1.0,
      enableBreakout: true,
    });
    expect(res.signals).toHaveLength(0);
    expect(res.filterStats.chasingRange).toBe(1);
  });

  it("requires actual liquidity sweep outside ORB edge when requireReversalSweep is on", () => {
    // Low only touches 23981 (inside 23980..23983 band, did NOT sweep below 23980)
    const noSweep = makeBars(day, 300, [
      [24000, 24040, 23980, 24020],
      [24020, 24035, 23990, 24015],
      [24015, 24038, 24000, 24025],
      [23990, 24005, 23981, 24003],
    ]);
    const rBlocked = runOrbProStrategy(noSweep, 300, {
      ...relaxed,
      enableBreakout: false,
      enableRetest: false,
      enableMomentum: false,
      enableReversal: true,
      requireReversalSweep: true,
    });
    expect(rBlocked.signals).toHaveLength(0);

    // Sweeps strictly below 23980 (low 23975) and closes strongly back inside
    const withSweep = makeBars(day, 300, [
      [24000, 24040, 23980, 24020],
      [24020, 24035, 23990, 24015],
      [24015, 24038, 24000, 24025],
      [23988, 24005, 23975, 24004], // body 16 / range 30 = 53% >= 45%, swept 23975 < 23980
    ]);
    const rOk = runOrbProStrategy(withSweep, 300, {
      ...relaxed,
      enableBreakout: false,
      enableRetest: false,
      enableMomentum: false,
      enableReversal: true,
      requireReversalSweep: true,
    });
    expect(rOk.signals[0]).toMatchObject({ setupKind: "Reversal", side: 1 });
  });

  it("blocks late first trade after 14:00 IST and trails SL to BE at trailAtR=0.8", () => {
    const late = makeBars(day, 300, [
      [24000, 24040, 23980, 24020],
      [24020, 24035, 23990, 24015],
      [24015, 24038, 24000, 24025],
      // Fill flat bars until 14:00 IST (index 57 = 285m / 5m)
      ...Array.from({ length: 54 }, (): BarTuple => [24010, 24020, 24000, 24012]),
      [24012, 24062, 24011, 24060],
    ]);
    const rLate = runOrbProStrategy(late, 300, {
      ...relaxed,
      skipLateFirstTrade: true,
      enableBreakout: true,
    });
    expect(rLate.signals).toHaveLength(0);
    expect(rLate.filterStats.lateFirstTrade).toBe(1);

    // Trail @ 0.8R protects against reversal turning into full -1R loss
    const trail = makeBars(day, 300, [
      [24000, 24040, 23980, 24020],
      [24020, 24035, 23990, 24015],
      [24015, 24038, 24000, 24025],
      [24025, 24060, 24024, 24055], // Buy 24055, SL 24035 (risk 20), 0.8R = 24071
      [24055, 24072, 24052, 24068], // Hits 0.8R -> SL moves to 24055
      [24068, 24070, 24048, 24050], // Pulls back to 24055 -> exits BE (0 pts, not -20!)
    ]);
    const trailSettings = {
      ...relaxed,
      scalpMode: true,
      premiumSlPoints: 10,
      premiumTargetPoints: 20,
      optionDelta: 0.5,
      trailAtR: 0.8,
      trailingToBreakeven: true,
      partialBookAtOneR: false,
      enableBreakout: true,
    };
    const inProgress = runOrbProStrategy(trail.slice(0, 5), 300, trailSettings);
    expect(inProgress.signals[0]?.settlement).toMatchObject({
      outcome: "active", trailedToBreakeven: true,
      trailTime: trail[4]!.time, trailEffectiveTime: trail[5]!.time,
    });
    const marks = buildOrbProMarks(trail.slice(0, 5), inProgress, day, trail[4]!.time);
    expect(marks.some((mark) => mark.text === "SL→BE")).toBe(true);
    expect(marks.find((mark) => mark.shape === "trend_line" && mark.text.startsWith("SL 24035"))?.extendRight).toBe(false);

    const gapped = runOrbProStrategy([...trail.slice(0, 4), trail[5]!], 300, trailSettings);
    expect(gapped.signals[0]?.settlement.outcome).toBe("unavailable");
    expect(gapped.summary.resolvedTrades).toBe(0);

    const rTrail = runOrbProStrategy(trail, 300, trailSettings);
    expect(rTrail.signals[0]?.settlement).toMatchObject({
      outcome: "breakeven",
      points: 0,
      trailedToBreakeven: true,
    });
  });

  it("exposes lowLoss preset with strict anti-fakeout defaults", () => {
    const low = orbProPresets.lowLoss.patch;
    expect(low.enableBreakout).toBe(false);
    expect(low.enableMomentum).toBe(false);
    expect(low.enableRetest).toBe(true);
    expect(low.enableReversal).toBe(true);
    expect(low.requireHtfTrend).toBe(true);
    expect(low.requireReversalSweep).toBe(true);
    expect(low.skipExhaustedBreakout).toBe(true);
    expect(low.skipExtendedFromOrb).toBe(true);
    expect(low.skipLateFirstTrade).toBe(true);
    expect(low.partialBookAtOneR).toBe(true);
    expect(low.trailAtR).toBe(0.8);
    expect(
      orbProConfigSchema.safeParse({ ...defaultOrbProConfig, ...low }).success,
    ).toBe(true);
  });
});
