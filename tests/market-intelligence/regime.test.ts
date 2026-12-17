import { describe, it, expect } from "vitest";
import {
  advanceRegime,
  evaluateMarketIntelligence,
  observeRegime,
  prepareMarketData,
  indicatorPoints,
  confirmedStructure,
  percentileRank,
  validateMarketConfig,
  type MarketConfig,
  type Classification,
  type RegimeObservation,
} from "../../src/shared/market-intelligence";
import {
  open,
  spot,
  cfg,
  trend,
  sideways,
  candle,
  breakoutCfg,
  bullishBreak,
  bearishBreak,
  fakeBreak,
  breakAt,
} from "./fixtures";

const evaluate = (
  bars: ReturnType<typeof trend>,
  config = cfg,
  asOf = open + bars.length * 60,
) =>
  evaluateMarketIntelligence({
    spot: spot(bars),
    asOfSec: asOf,
    config,
    signals: [],
  });
describe("market regimes (synthetic scenarios)", () => {
  it("identifies strong bullish and bearish trends with DI, EMA slope, separation and ER", () => {
    for (const d of [1, -1] as const) {
      const r = evaluate(trend(45, d));
      expect(r.dataQuality.status).toBe("READY");
      expect(r.trend).toBe(d === 1 ? "STRONG_BULLISH" : "STRONG_BEARISH");
      expect(r.marketRegime).toBe(r.trend);
      expect(r.bias).toBe(d === 1 ? "BULLISH" : "BEARISH");
      expect(r.trendStrength).toBeGreaterThan(95);
      expect(d * r.observation.indicators!.emaSlopeAtr!).toBeGreaterThan(0);
      expect(d * r.observation.indicators!.emaSeparationAtr!).toBeGreaterThan(
        0,
      );
      expect(
        d *
          (r.observation.indicators!.diPlus! -
            r.observation.indicators!.diMinus!),
      ).toBeGreaterThan(0);
      expect(r.observation.indicators?.efficiencyRatio).toBe(1);
    }
  });
  it("distinguishes weak directional trend by configurable strong threshold", () => {
    const stricter = {
      ...cfg,
      regime: { ...cfg.regime, strongSlopeAtr: 2, strongSeparationAtr: 10 },
    };
    expect(evaluate(trend(40), stricter).trend).toBe("WEAK_BULLISH");
    expect(evaluate(trend(40, -1), stricter).trend).toBe("WEAK_BEARISH");
  });
  it("identifies sideways behavior and does not call constant volatility extreme", () => {
    const r = evaluate(sideways(40));
    expect(r.marketRegime).toBe("SIDEWAYS");
    expect(r.bias).toBe("NEUTRAL");
    expect(r.observation.indicators?.adx).toBe(0);
    expect(r.observation.indicators?.atrPercentile).toBe(0.5);
  });
  it("detects high volatility from ATR percentile without fabricating trend strength", () => {
    const rows = trend(39);
    const last = rows.at(-1)!.close;
    const r = evaluate([
      ...rows,
      candle(39, last, last + 30, last - 30, last + 0.5),
    ]);
    expect(r.volatility).toBe("HIGH_VOLATILITY");
    expect(r.marketRegime).toBe("HIGH_VOLATILITY");
    expect(r.observation.indicators?.atrPercentile).toBe(1);
  });
  it("detects low volatility without confusing uncompressed bandwidth", () => {
    const rows = trend(39, 1, open, 1000, 5);
    const last = rows.at(-1)!.close;
    const r = evaluate([
      ...rows,
      candle(39, last, last + 4.1, last - 0.1, last + 4),
    ]);
    expect(r.volatility).toBe("LOW_VOLATILITY");
    expect(r.marketRegime).toBe("LOW_VOLATILITY");
  });
  it("detects compression using both ATR and bandwidth ranks", () => {
    const rows = sideways(30);
    for (let i = 30; i < 38; i++) {
      const o = 1000 + (i % 2 ? 0.1 : 0),
        c = 1000 + (i % 2 ? 0 : 0.1);
      rows.push(candle(i, o, 1000.15, 999.95, c));
    }
    // First shrinking observation; both ranks are below the prior sample.
    const r = evaluate(rows.slice(0, 31));
    expect(r.volatility).toBe("VOLATILITY_COMPRESSION");
    expect(r.marketRegime).toBe("VOLATILITY_COMPRESSION");
  });
  it("identifies a closed directional breakout and not a wick-only fake", () => {
    const a = evaluate([...sideways(20), bullishBreak], breakoutCfg);
    expect(a.marketRegime).toBe("BREAKOUT");
    expect(a.observation.breakout).toMatchObject({
      direction: "BULLISH",
      level: 1002,
      confirmedSec: breakAt,
    });
    const b = evaluate([...sideways(20), bearishBreak], breakoutCfg);
    expect(b.marketRegime).toBe("BREAKOUT");
    expect(b.observation.breakout.direction).toBe("BEARISH");
    expect(
      evaluate([...sideways(20), fakeBreak], breakoutCfg).observation.breakout
        .direction,
    ).toBe("NEUTRAL");
    const failed = evaluate(
      [...sideways(20), bullishBreak, candle(21, 1004, 1004.2, 1000, 1001)],
      breakoutCfg,
    );
    expect(failed.observation.breakout.direction).toBe("NEUTRAL");
  });
  it("handles conflicting indicators as uncertain rather than forcing direction", () => {
    const config = {
      ...cfg,
      regime: {
        ...cfg.regime,
        strongSlopeAtr: 99,
        weakSlopeAtr: 99,
        sidewaysAdx: 0,
      },
    };
    const r = evaluate(trend(40), config);
    expect(r.marketRegime).toBe("UNCERTAIN");
    expect(r.selection.decision).toBe("NO_TRADE");
  });
  it("requires a complete prior session for gap-up and gap-down normalization", () => {
    const prior = sideways(375, open - 86400);
    const previousClose = prior.at(-1)!.close;
    for (const d of [1, -1] as const) {
      const now = trend(30, d, open, previousClose + d * 10);
      const r = evaluate([...prior, ...now], cfg, open + 30 * 60);
      expect(r.observation.gap).toMatchObject({
        kind: d === 1 ? "GAP_UP" : "GAP_DOWN",
        points: d * 10,
      });
      expect(d * r.observation.gap.atrUnits!).toBeGreaterThan(0);
      const missing = evaluate(
        [...prior.slice(1), ...now],
        cfg,
        open + 30 * 60,
      );
      expect(missing.observation.gap.kind).toBe("UNKNOWN");
    }
  });
  it("explicitly withholds during warmup and flat zero ATR", () => {
    const short = evaluate(trend(2));
    expect(short.dataQuality.status).toBe("INSUFFICIENT_WARMUP");
    expect(short.marketRegime).toBe("UNCERTAIN");
    const flat = Array.from({ length: 40 }, (_, i) =>
      candle(i, 1000, 1000, 1000, 1000),
    );
    expect(evaluate(flat).dataQuality.status).toBe("INSUFFICIENT_WARMUP");
  });
});
describe("indicator math and confirmed structure", () => {
  it("reuses Wilder ATR and DI/ADX with exact simple reference cases", () => {
    const p = indicatorPoints(trend(20), cfg.indicators);
    expect(p[0]?.atr).toBeNull();
    expect(p[2]?.atr).toBeCloseTo(3.6);
    expect(p[3]?.priorAtr).toBeCloseTo(3.6);
    expect(p.at(-1)?.diPlus).toBeCloseTo((100 * 2) / 3.6);
    expect(p.at(-1)?.diMinus).toBe(0);
    expect(p.at(-1)?.adx).toBeCloseTo(100);
    expect(percentileRank(5, [5, 5, 5], 3)).toBe(0.5);
    expect(percentileRank(6, [5, 5, 5], 3)).toBe(1);
    expect(percentileRank(5, [4, 5, 6], 4)).toBeNull();
  });
  it("calculates VWAP only when trusted same-instrument volume is complete", () => {
    const rows = sideways(30);
    const r = evaluate(rows);
    expect(r.observation.indicators?.vwap).toBeCloseTo(
      (1002 + 999 + 1000.5) / 3,
    );
    const unavailable = evaluateMarketIntelligence({
      spot: spot(rows, false),
      config: cfg,
      asOfSec: open + 30 * 60,
      signals: [],
    });
    expect(unavailable.observation.indicators?.vwap).toBeNull();
    const missing = [...rows];
    missing[3] = { ...missing[3]!, volume: undefined };
    expect(evaluate(missing).observation.indicators?.vwap).toBeNull();
  });
  it("confirms strict HH/HL and LL/LH only after right-hand bar, not ties", () => {
    const rows = [
      candle(0, 9, 10, 8, 9),
      candle(1, 10, 12, 9, 11),
      candle(2, 10, 11, 7, 8),
      candle(3, 11, 14, 10, 13),
      candle(4, 12, 13, 9, 10),
      candle(5, 13, 15, 11, 14),
    ];
    const full = confirmedStructure(rows, 1, 1, 1);
    expect(full.state).toBe("HIGHER_HIGHS_HIGHER_LOWS");
    expect(full.pivots).toContainEqual({
      kind: "HIGH",
      price: 14,
      openSec: open + 180,
      confirmedSec: open + 300,
    });
    expect(
      confirmedStructure(rows.slice(0, 4), 1, 1, 1).pivots.some(
        (p) => p.price === 14,
      ),
    ).toBe(false);
    const mirrored = rows.map((b) => ({
      ...b,
      open: 100 - b.open,
      close: 100 - b.close,
      high: 100 - b.low,
      low: 100 - b.high,
    }));
    expect(confirmedStructure(mirrored, 1, 1, 1).state).toBe(
      "LOWER_HIGHS_LOWER_LOWS",
    );
    expect(confirmedStructure(sideways(20), 1, 1, 1).pivots).toEqual([]);
  });
  it.each([
    { ...cfg, indicators: { ...cfg.indicators, atrPeriod: 0 } },
    { ...cfg, indicators: { ...cfg.indicators, emaFast: 10 } },
    {
      ...cfg,
      regime: { ...cfg.regime, highAtrPercentile: 0.1, lowAtrPercentile: 0.9 },
    },
    {
      ...cfg,
      selection: {
        ...cfg.selection,
        weights: { regime: 0, priceAction: 0, rewardRisk: 0, volume: 0 },
      },
    },
    { ...cfg, higherMinutes: 1 },
    { ...cfg, maxDecisionLagSec: -1 },
  ])("rejects invalid configuration", (config) =>
    expect(() => validateMarketConfig(config)).toThrow(RangeError),
  );
});
describe("hysteresis", () => {
  const first = observeRegime(
    prepareMarketData(spot(trend(40)), open + 40 * 60, cfg),
    cfg,
  );
  const bear: Classification = {
    regime: "STRONG_BEARISH",
    trend: "STRONG_BEARISH",
    volatility: "NORMAL",
    bias: "BEARISH",
    breakoutDirection: "NEUTRAL",
  };
  const next = (
    i: number,
    raw: Classification = bear,
    status: RegimeObservation["status"] = "READY",
  ) => ({ ...first, decisionSec: first.decisionSec + i * 60, raw, status });
  it("requires consecutive distinct closes and cancels flicker", () => {
    const config: MarketConfig = {
      ...cfg,
      regime: { ...cfg.regime, hysteresisBars: 3 },
    };
    const a = advanceRegime(undefined, first, config);
    const b = advanceRegime(a, next(1), config);
    expect(b.stable).toEqual(a.stable);
    expect(b.pendingCount).toBe(1);
    expect(advanceRegime(b, next(1), config)).toEqual(b);
    expect(advanceRegime(b, next(2, first.raw), config).pending).toBeNull();
    const c = advanceRegime(b, next(2), config);
    const d = advanceRegime(c, next(3), config);
    expect(d.stable).toEqual(bear);
    expect(d.pendingCount).toBe(0);
  });
  it("immediately fails closed on missing data; skipped close restarts classification", () => {
    const a = advanceRegime(undefined, first, cfg);
    const bad = advanceRegime(a, next(1, bear, "MISSING_CANDLES"), cfg);
    expect(bad.stable.regime).toBe("UNCERTAIN");
    expect(advanceRegime(a, next(4), cfg).stable).toEqual(bear);
    expect(() => advanceRegime(a, next(-1), cfg)).toThrow(RangeError);
  });
});

it("detects breakout from already-observed compression without future bandwidth", () => {
  const rows = sideways(30);
  rows.push(candle(30, 1000, 1000.15, 999.95, 1000.1));
  expect(evaluate(rows, breakoutCfg).volatility).toBe("VOLATILITY_COMPRESSION");
  rows.push(candle(31, 1000.1, 1004.2, 1000, 1004));
  const r = evaluate(rows, breakoutCfg);
  expect(r.observation.breakout).toMatchObject({
    direction: "BULLISH",
    fromCompression: true,
  });
});
