import { describe, expect, it } from "vitest";
import type { Candle } from "../src/shared/chart-strategies";
import {
  buildBigBarEmaMarks,
  calcADX,
  calcATR,
  calcEMA,
  calcSupertrend,
  createBigBarEmaController,
  defaultBigBarEmaConfig,
  detectBigBar,
  drawSignal,
  mapPremiumToIndex,
  runBigBarEmaStrategy,
  summarizeBigBarEmaBacktest,
} from "../src/shared/research/big-bar-ema";
import { dateOpen } from "../src/shared/research/toolbar-backtest";
import { flashMarks } from "../src/main/browser/flash";
import { backtestPlan } from "../src/main/browser/toolbar-backtest";

const DAY = dateOpen("2025-01-02");
const PREV_DAY = dateOpen("2025-01-01");
const STEP = 300;

function makeTrendBars(
  dayStart: number,
  count: number,
  startPrice: number,
  stepDelta: number,
  wick = 2,
): Candle[] {
  const bars: Candle[] = [];
  let price = startPrice;
  for (let i = 0; i < count; i++) {
    const open = price;
    const close = price + stepDelta;
    const high = Math.max(open, close) + wick;
    const low = Math.min(open, close) - wick;
    bars.push({ time: dayStart + i * STEP, open, high, low, close });
    price = close;
  }
  return bars;
}

const relaxedOverrides = {
  ...defaultBigBarEmaConfig,
  maxExtensionAtr: 4,
  maxExtensionPct: 0.01,
  requireEmaTrend: false,
  minAdx: 0,
  maxAdx: 0,
  requireDiAlignment: false,
  requireSupertrend: false,
  minGrade: "B" as const,
};

describe("Big Bar Pro + 9/15 EMA Strategy", () => {
  it("calculates SMA-seeded EMA, Wilder ATR, ADX/+DI/-DI, and Supertrend accurately", () => {
    const closes = [10, 11, 12, 13, 14, 15, 16];
    const ema3 = calcEMA(closes, 3);
    expect(Number.isNaN(ema3[0])).toBe(true);
    expect(Number.isNaN(ema3[1])).toBe(true);
    expect(ema3[2]).toBeCloseTo(11);
    expect(ema3[3]).toBeCloseTo(12);

    const bars = makeTrendBars(DAY, 60, 24000, 6, 2);
    const atr = calcATR(bars, 14);
    expect(Number.isNaN(atr[12])).toBe(true);
    expect(atr[13]).toBeGreaterThan(0);

    const { adx, plusDI, minusDI } = calcADX(bars, 14);
    expect(adx.at(-1)!).toBeGreaterThan(30);
    expect(plusDI.at(-1)!).toBeGreaterThan(minusDI.at(-1)!);

    const st = calcSupertrend(bars, 10, 3);
    expect(st.direction.at(-1)).toBe(1);
    expect(Number.isFinite(st.line.at(-1)!)).toBe(true);
  });

  it("uses balanced defaults and exposes Active / Balanced / Strict presets", () => {
    expect(defaultBigBarEmaConfig.maxSignalsPerDay).toBe(2);
    expect(defaultBigBarEmaConfig.minGrade).toBe("A");
    expect(defaultBigBarEmaConfig.stopDayAfterLoss).toBe(true);
    expect(defaultBigBarEmaConfig.minAdx).toBe(18);
    expect(defaultBigBarEmaConfig.maxAdx).toBe(50);
    expect(defaultBigBarEmaConfig.requireEmaTrend).toBe(false);
    expect(defaultBigBarEmaConfig.requireSupertrend).toBe(false);
    expect(defaultBigBarEmaConfig.requireStrongConfirm).toBe(true);
  });

  it("detects valid momentum Big Bar, rejects wick rejection bars, and tags high conviction", () => {
    const bars: Candle[] = Array.from({ length: 11 }, (_, i) => ({
      time: DAY + i * STEP,
      open: 24000 + i * 2,
      high: 24008 + i * 2,
      low: 23998 + i * 2,
      close: 24005 + i * 2,
    }));
    bars.push({
      time: DAY + 11 * STEP,
      open: 24022,
      high: 24050,
      low: 24020,
      close: 24047,
    });
    const atr = calcATR(bars, 14);
    const detected = detectBigBar(bars, 11, atr, defaultBigBarEmaConfig, {
      pdh: 24035,
      orbHigh: 24030,
    });
    expect(detected).not.toBeNull();
    expect(detected?.side).toBe(1);
    expect(detected?.highConviction).toBe(true);
    expect(detected?.brokenLevels).toEqual(
      expect.arrayContaining(["PDH", "ORB High"]),
    );

    bars[11] = {
      time: DAY + 11 * STEP,
      open: 24022,
      high: 24060,
      low: 24020,
      close: 24034,
    };
    expect(detectBigBar(bars, 11, atr, defaultBigBarEmaConfig)).toBeNull();
  });

  it("confirms strong bullish breakout with full pro confluence (EMA50 + ADX + Supertrend)", () => {
    // 55 warm-up bars in strong uptrend so EMA50, ADX(14), Supertrend(10,3) all align cleanly
    const prev = makeTrendBars(PREV_DAY + 20 * STEP, 55, 23800, 4, 2);
    const today = makeTrendBars(DAY, 10, 24020, 4, 2);
    const setupTime = DAY + 10 * STEP;
    today.push(
      { time: setupTime, open: 24060, high: 24084, low: 24058, close: 24082 },
      // Weak doji/wick rejection bar — MUST be rejected by strong confirm filter
      { time: setupTime + STEP, open: 24082, high: 24100, low: 24080, close: 24086 },
      // Strong close breakout bar
      { time: setupTime + 2 * STEP, open: 24086, high: 24096, low: 24084, close: 24094 },
      { time: setupTime + 3 * STEP, open: 24094, high: 24180, low: 24092, close: 24175 },
    );
    const result = runBigBarEmaStrategy([...prev, ...today], STEP, {
      ...defaultBigBarEmaConfig,
      requireEmaTrend: true,
      requireSupertrend: true,
      minAdx: 20,
      maxAdx: 0,
      maxExtensionAtr: 5,
      maxExtensionPct: 0.01,
    });
    expect(result.signals.length).toBeGreaterThanOrEqual(1);
    const sig = result.signals[0]!;
    expect(sig.side).toBe(1);
    expect(sig.adx).toBeGreaterThan(20);
    expect(sig.supertrendDir).toBe(1);
    expect(sig.emaTrend).toBeLessThan(sig.entry);
    expect(sig.settlement.outcome).toBe("target");

    const marks = drawSignal(sig, setupTime + 3 * STEP, STEP);
    expect(marks.some((m) => m.shape === "rectangle" && m.text === "BIG BAR")).toBe(true);
    expect(marks.some((m) => m.shape === "trend_line" && m.dashed && m.color === "#dc2626")).toBe(true);
    expect(marks.some((m) => m.shape === "trend_line" && m.dashed && m.color === "#16a34a")).toBe(true);
    expect(marks.some((m) => m.shape === "text" && m.text === "Target Hit")).toBe(true);

    const allMarks = buildBigBarEmaMarks([...prev, ...today], result, DAY, setupTime + 3 * STEP, STEP, {
      ...defaultBigBarEmaConfig,
      requireEmaTrend: true,
    });
    expect(allMarks.some((m) => m.shape === "path" && m.text === "EMA 9")).toBe(true);
    expect(allMarks.some((m) => m.shape === "path" && m.text === "EMA 15")).toBe(true);
    expect(allMarks.some((m) => m.shape === "path" && m.text === "EMA 50")).toBe(true);
  });

  it("blocks weak confirmation candles with giant opposite rejection wicks", () => {
    const prev = makeTrendBars(PREV_DAY + 20 * STEP, 55, 23800, 4, 2);
    const today = makeTrendBars(DAY, 10, 24020, 4, 2);
    const setupTime = DAY + 10 * STEP;
    today.push(
      { time: setupTime, open: 24060, high: 24084, low: 24058, close: 24082 },
      // Huge upper wick: range 30, upper wick 15 (50% > 35%)
      { time: setupTime + STEP, open: 24082, high: 24110, low: 24080, close: 24095 },
    );
    const res = runBigBarEmaStrategy([...prev, ...today], STEP, {
      ...defaultBigBarEmaConfig,
      maxAdx: 0,
      maxExtensionAtr: 5,
      maxExtensionPct: 0.01,
    });
    expect(res.signals.filter((s) => s.setupTime === setupTime)).toHaveLength(0);
    expect(res.filterStats.weakConfirm).toBeGreaterThanOrEqual(1);
  });

  it("blocks exhausted ADX blow-off entries above maxAdx", () => {
    const prev = makeTrendBars(PREV_DAY + 20 * STEP, 55, 23800, 4, 2);
    const today = makeTrendBars(DAY, 10, 24020, 4, 2);
    const setupTime = DAY + 10 * STEP;
    today.push(
      { time: setupTime, open: 24060, high: 24084, low: 24058, close: 24082 },
      { time: setupTime + STEP, open: 24082, high: 24092, low: 24080, close: 24090 },
    );
    const res = runBigBarEmaStrategy([...prev, ...today], STEP, {
      ...defaultBigBarEmaConfig,
      maxAdx: 50,
      maxExtensionAtr: 5,
      maxExtensionPct: 0.01,
    });
    expect(res.signals.filter((s) => s.setupTime === setupTime)).toHaveLength(0);
    expect(res.filterStats.adxExhausted).toBeGreaterThanOrEqual(1);
  });

  it("books 50% at +1R when partialBookAtOneR is enabled and stops day after win", () => {
    const prev = makeTrendBars(PREV_DAY + 20 * STEP, 55, 23800, 4, 2);
    const today = makeTrendBars(DAY, 10, 24020, 4, 2);
    const setupTime = DAY + 10 * STEP;
    today.push(
      { time: setupTime, open: 24060, high: 24084, low: 24058, close: 24082 },
      { time: setupTime + STEP, open: 24082, high: 24092, low: 24080, close: 24090 }, // entry 24090, risk ~32
      // Hits +1R (~24122) then pulls back to entry
      { time: setupTime + 2 * STEP, open: 24090, high: 24130, low: 24089, close: 24124 },
      { time: setupTime + 3 * STEP, open: 24124, high: 24125, low: 24086, close: 24088 },
      // Second valid setup same day (should be blocked by stopDayAfterWin!)
      ...makeTrendBars(DAY + 14 * STEP, 10, 24090, 4, 2),
      { time: DAY + 24 * STEP, open: 24130, high: 24154, low: 24128, close: 24152 },
      { time: DAY + 25 * STEP, open: 24152, high: 24162, low: 24150, close: 24160 },
    );
    const res = runBigBarEmaStrategy([...prev, ...today], STEP, {
      ...relaxedOverrides,
      partialBookAtOneR: true,
      trailingToBreakeven: true,
      stopDayAfterWin: true,
      maxSignalsPerDay: 2,
    });
    expect(res.signals).toHaveLength(1);
    const sig = res.signals[0]!;
    expect(sig.settlement.partialBooked).toBe(true);
    expect(sig.settlement.points).toBeGreaterThan(0);
    expect(sig.settlement.rMultiple).toBeCloseTo(0.5);
    expect(res.summary.wins).toBe(1);
    expect(res.summary.winRate).toBe(100);
    expect(res.filterStats.stopAfterWin).toBeGreaterThanOrEqual(1);
  });

  it("maps 10 pt premium SL / 20 pt premium target onto main index chart via Delta with exact INR", () => {
    const mapped = mapPremiumToIndex(10, 20, 0.5);
    expect(mapped).toEqual({
      delta: 0.5,
      spotSlPoints: 20,
      spotTargetPoints: 40,
      rewardRatio: 2,
    });

    const prev = makeTrendBars(PREV_DAY + 20 * STEP, 55, 23800, 4, 2);
    const today = makeTrendBars(DAY, 10, 24020, 4, 2);
    const setupTime = DAY + 10 * STEP;
    today.push(
      { time: setupTime, open: 24060, high: 24084, low: 24058, close: 24082 },
      { time: setupTime + STEP, open: 24082, high: 24092, low: 24080, close: 24090 }, // entry 24090
      // SL = 24070 (-20 idx = -10 prem), Target = 24130 (+40 idx = +20 prem)
      { time: setupTime + 2 * STEP, open: 24090, high: 24135, low: 24089, close: 24132 },
    );
    const res = runBigBarEmaStrategy([...prev, ...today], STEP, {
      ...relaxedOverrides,
      scalpMode: true,
      premiumSlPoints: 10,
      premiumTargetPoints: 20,
      optionDelta: 0.5,
      lotSize: 75,
      lots: 1,
      roundTripFee: 40,
    });
    expect(res.signals).toHaveLength(1);
    const sig = res.signals[0]!;
    expect(sig.slSource).toBe("premium");
    expect(sig.stop).toBe(24070);
    expect(sig.target).toBe(24130);
    expect(sig.settlement.outcome).toBe("target");
    expect(sig.settlement.points).toBe(40);
    expect(sig.settlement.premiumPoints).toBe(20);
    expect(sig.settlement.grossInr).toBe(1500);
    expect(sig.settlement.netInr).toBe(1460);
    expect(res.summary.scalpMode).toBe(true);
    expect(res.summary.totalPremiumPoints).toBe(20);
    expect(res.summary.totalNetInr).toBe(1460);

    const marks = drawSignal(sig, setupTime + 2 * STEP, STEP);
    expect(marks.some((m) => m.text.includes("(-10p prem)"))).toBe(true);
    expect(marks.some((m) => m.text.includes("(+20p prem)"))).toBe(true);
  });

  it("cancels setup when no breakout close occurs within 3 candles", () => {
    const prev = makeTrendBars(PREV_DAY + 50 * STEP, 25, 24000, 4, 2);
    const today = makeTrendBars(DAY, 10, 24100, 4, 2);
    const setupTime = DAY + 10 * STEP;
    today.push(
      { time: setupTime, open: 24140, high: 24164, low: 24138, close: 24162 },
      { time: setupTime + STEP, open: 24161, high: 24163, low: 24155, close: 24159 },
      { time: setupTime + 2 * STEP, open: 24159, high: 24163, low: 24154, close: 24158 },
      { time: setupTime + 3 * STEP, open: 24158, high: 24162, low: 24153, close: 24156 },
      { time: setupTime + 4 * STEP, open: 24156, high: 24180, low: 24155, close: 24178 },
    );
    const result = runBigBarEmaStrategy([...prev, ...today], STEP, relaxedOverrides);
    expect(result.signals.filter((s) => s.setupTime === setupTime)).toHaveLength(0);
    expect(result.setups.find((s) => s.setupTime === setupTime)?.status).toBe("expired");
  });

  it("skips sideways chop where EMA gap < 0.04%", () => {
    const flat = makeTrendBars(DAY, 30, 24000, 0, 2);
    flat[25] = { time: DAY + 25 * STEP, open: 24000, high: 24026, low: 23999, close: 24024 };
    flat[26] = { time: DAY + 26 * STEP, open: 24024, high: 24035, low: 24022, close: 24032 };
    const result = runBigBarEmaStrategy(flat, STEP, relaxedOverrides);
    expect(result.signals).toHaveLength(0);
    expect(result.filterStats.emaGap).toBeGreaterThanOrEqual(1);
  });

  it("skips 09:15 first candle, stops day after 1 SL, and trails SL to breakeven at 1R", () => {
    const prev = makeTrendBars(PREV_DAY + 20 * STEP, 55, 23800, 4, 2);
    const today: Candle[] = [
      { time: DAY, open: 24020, high: 24050, low: 24018, close: 24048 },
      ...makeTrendBars(DAY + STEP, 9, 24048, 4, 2),
    ];
    const setupTime = DAY + 10 * STEP;
    today.push(
      { time: setupTime, open: 24084, high: 24108, low: 24082, close: 24106 },
      { time: setupTime + STEP, open: 24106, high: 24116, low: 24104, close: 24114 },
      { time: setupTime + 2 * STEP, open: 24114, high: 24156, low: 24113, close: 24150 },
      { time: setupTime + 3 * STEP, open: 24150, high: 24151, low: 24110, close: 24112 },
    );
    const result = runBigBarEmaStrategy([...prev, ...today], STEP, {
      ...defaultBigBarEmaConfig,
      maxAdx: 0,
      maxExtensionAtr: 5,
      maxExtensionPct: 0.01,
      trailingToBreakeven: true,
    });
    expect(result.setups.some((s) => s.setupTime === DAY)).toBe(false);
    const sig = result.signals.find((s) => s.setupTime === setupTime);
    expect(sig?.settlement.trailedToBreakeven).toBe(true);
    expect(sig?.settlement.outcome).toBe("breakeven");

    // Now test stopDayAfterLoss: first trade hits SL, second valid trade same day is blocked
    const lossBars = makeTrendBars(DAY, 10, 24020, 4, 2);
    lossBars.push(
      { time: DAY + 10 * STEP, open: 24060, high: 24084, low: 24058, close: 24082 },
      { time: DAY + 11 * STEP, open: 24082, high: 24092, low: 24080, close: 24090 },
      // SL hit
      { time: DAY + 12 * STEP, open: 24090, high: 24091, low: 24050, close: 24055 },
      ...makeTrendBars(DAY + 13 * STEP, 10, 24060, 4, 2),
      { time: DAY + 23 * STEP, open: 24100, high: 24124, low: 24098, close: 24122 },
      { time: DAY + 24 * STEP, open: 24122, high: 24132, low: 24120, close: 24130 },
    );
    const stoppedRes = runBigBarEmaStrategy([...prev, ...lossBars], STEP, {
      ...relaxedOverrides,
      stopDayAfterLoss: true,
      maxSignalsPerDay: 3,
    });
    expect(stoppedRes.signals).toHaveLength(1);
    expect(stoppedRes.signals[0]!.settlement.outcome).toBe("stop");
    expect(stoppedRes.filterStats.stopAfterLoss).toBeGreaterThanOrEqual(1);
  });

  it("supports start/stop/clear/onNewCandle controller and auto-clears on day rollover", () => {
    const ctrl = createBigBarEmaController(STEP, relaxedOverrides);
    const prev = makeTrendBars(PREV_DAY + 50 * STEP, 25, 24000, 4, 2);
    expect(ctrl.onNewCandle(prev[0]!).marks).toEqual([]);
    ctrl.start();
    expect(ctrl.isRunning()).toBe(true);
    for (const b of prev) ctrl.onNewCandle(b);
    const nextDayBar = ctrl.onNewCandle({
      time: DAY,
      open: 24100,
      high: 24105,
      low: 24098,
      close: 24103,
    });
    expect(nextDayBar.dayCleared).toBe(true);
    ctrl.stop();
    expect(ctrl.isRunning()).toBe(false);
    ctrl.clear();
    expect(ctrl.getLogs()).toEqual([]);
  });

  it("integrates with Flash marks and Backtest report metrics including filterStats", () => {
    const bars = Array.from({ length: 75 }, (_, i) => {
      const time = DAY + i * STEP;
      if (i === 55) return { time, open: 24300, high: 24324, low: 24298, close: 24322 };
      if (i === 56) return { time, open: 24322, high: 24332, low: 24320, close: 24330 };
      if (i === 57) return { time, open: 24330, high: 24410, low: 24328, close: 24405 };
      const c = 24080 + i * 4;
      return { time, open: c - 2, high: c + 2, low: c - 4, close: c };
    });
    const cfg = {
      ...defaultBigBarEmaConfig,
      requireEmaTrend: true,
      maxAdx: 0,
      maxExtensionAtr: 5,
      maxExtensionPct: 0.01,
    };
    const view = {
      symbol: "NIFTY",
      resolution: "5",
      from: DAY,
      to: DAY + 22500,
    };
    const flash = flashMarks(
      {
        view,
        description: "NIFTY 50",
        rows: bars.map((b) => [b.time, b.open, b.high, b.low, b.close]),
      },
      DAY + 22502,
      8,
      ["bigbar"],
      false,
      true,
      { bigBarEma: cfg },
    );
    expect(flash.insight.bigBarEmaSummary).toBeDefined();
    expect(flash.marks.some((m) => m.shape === "path" && m.text === "EMA 50")).toBe(true);

    const { report } = backtestPlan(
      {
        type: "chartBacktest",
        flashHistory: "chart",
        layers: ["bigbar"],
        from: "2025-01-02",
        to: "2025-01-02",
        draw: true,
        stopPoints: 8,
        bigBarEma: cfg,
      },
      {
        view,
        symbol: "NIFTY",
        description: "NIFTY 50",
        bars,
        reference: bars,
        minutes: undefined,
        developing: undefined,
        comparison: undefined,
        legend: undefined,
        asOf: DAY + 22502,
        tab: "tab",
      },
    );
    expect(report.bigBarEmaSummary).toEqual(
      summarizeBigBarEmaBacktest(
        report.bigBarEmaSignals ?? [],
        report.bigBarEmaSummary?.filterStats,
      ),
    );
  });
});
