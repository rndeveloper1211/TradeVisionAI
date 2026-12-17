import { describe, expect, it } from "vitest";
import {
  riskAnalytics,
  monteCarloRisk,
  compareRiskVariants,
  defaultResearchVariants,
  defaultTradeConfig,
  standardRiskVariants,
  type ResearchDataset,
  type ResearchOpportunity,
  type ResearchVariant,
} from "../../src/shared/risk";
import { at, candle, contractId, history } from "./fixtures";

describe("closed-trade risk analytics", () => {
  it("matches a hand-calculated equity path", () => {
    const result = riskAnalytics([1000, -500, -800, 0, 2000, -100], 10000);
    expect(result).toMatchObject({
      tradeCount: 6,
      wins: 2,
      losses: 3,
      breakEven: 1,
      netPaise: 1600,
      grossWinningPaise: 3000,
      grossLosingPaise: 1400,
      maxDrawdownPaise: 1300,
      maxDrawdownBps: 1181,
      expectancyPaise: 267,
      averageWinPaise: 1500,
      averageLossPaise: -467,
      largestLosingStreak: 2,
    });
    expect(result.profitFactor).toBeCloseTo(3000 / 1400);
    expect(result.tradeSharpe).toBeGreaterThan(0);
  });
  it("includes starting peak, records drawdown beyond initial capital and zero breaks streak", () => {
    expect(riskAnalytics([-1000, 0, -1000], 1000)).toMatchObject({
      maxDrawdownPaise: 2000,
      maxDrawdownBps: 20000,
      largestLosingStreak: 1,
      profitFactor: 0,
    });
    expect(riskAnalytics([10, 10], 1000)).toMatchObject({
      maxDrawdownPaise: 0,
      profitFactor: null,
      tradeSharpe: null,
      averageLossPaise: null,
    });
  });
  it("returns null where sample statistics are undefined", () => {
    expect(riskAnalytics([], 1000)).toMatchObject({
      tradeCount: 0,
      expectancyPaise: null,
      averageWinPaise: null,
      averageLossPaise: null,
      profitFactor: null,
      tradeSharpe: null,
    });
    expect(riskAnalytics([0], 1000)).toMatchObject({
      expectancyPaise: 0,
      profitFactor: null,
      tradeSharpe: null,
    });
    expect(riskAnalytics([-1, 0], 1000).expectancyPaise).toBe(-1);
  });
  it("does not silently overflow", () => {
    expect(() => riskAnalytics([Number.MAX_SAFE_INTEGER], 1)).toThrow(
      RangeError,
    );
    expect(() => riskAnalytics([0.1], 1000)).toThrow(RangeError);
    expect(() => riskAnalytics([1], 0)).toThrow(RangeError);
  });
});
describe("seeded Monte Carlo and ruin", () => {
  const config = {
    startingCapitalPaise: 1000,
    ruinThresholdPaise: 0,
    paths: 200,
    tradesPerPath: 10,
    seed: 12345,
  };
  it("reproduces a seeded empirical bootstrap; different seeds alter mixed paths", () => {
    const sample = [-400, -200, 0, 300, 600];
    const a = monteCarloRisk(sample, config);
    expect(monteCarloRisk(sample, config)).toEqual(a);
    expect(monteCarloRisk(sample, { ...config, seed: 12346 })).not.toEqual(a);
    expect(a.riskOfRuin).toBe(a.ruinedPaths / a.paths);
    expect(a.ruinWilson95[0]).toBeLessThanOrEqual(a.riskOfRuin);
    expect(a.ruinWilson95[1]).toBeGreaterThanOrEqual(a.riskOfRuin);
    expect(a.finalEquityPaise.p05).toBeLessThanOrEqual(a.finalEquityPaise.p95);
  });
  it("handles certain first-passage ruin and no-ruin samples exactly", () => {
    const allLoss = monteCarloRisk([-300], { ...config, seed: 0 });
    expect(allLoss).toMatchObject({
      ruinedPaths: 200,
      riskOfRuin: 1,
      finalEquityPaise: { p05: -200, p50: -200, p95: -200 },
      maxDrawdownPaise: { p50: 1200, p95: 1200 },
    });
    expect(monteCarloRisk([100], config)).toMatchObject({
      ruinedPaths: 0,
      riskOfRuin: 0,
      finalEquityPaise: { p50: 2000 },
    });
    expect(
      monteCarloRisk([-100], { ...config, ruinThresholdPaise: 900 }),
    ).toMatchObject({ riskOfRuin: 1, finalEquityPaise: { p50: 900 } });
  });
  it.each([
    { paths: 0 },
    { tradesPerPath: 0 },
    { seed: -1 },
    { seed: 2 ** 32 },
    { ruinThresholdPaise: 1000 },
    { paths: 1_000_001 },
  ])("rejects invalid simulation settings %j", (patch) =>
    expect(() => monteCarloRisk([1], { ...config, ...patch })).toThrow(
      RangeError,
    ),
  );
  it("rejects empty sample and unsafe arithmetic", () => {
    expect(() => monteCarloRisk([], config)).toThrow(RangeError);
    expect(() => monteCarloRisk([Number.MAX_SAFE_INTEGER], config)).toThrow(
      RangeError,
    );
  });
});
describe("offline comparison framework (synthetic fixtures only)", () => {
  const dataset: ResearchDataset = {
    datasetId: "fixture",
    source: "unit-test synthetic candles",
    licenseOrPermission: "original fixture",
    classification: "SYNTHETIC_TEST",
    permittedForThisUse: true,
  };
  const bar0 = candle(0, 10000, 10800, 9600, 10700);
  const bar1 = candle(1, 10700, 11500, 10600, 11500);
  const opportunity: ResearchOpportunity = {
    id: "a",
    contractId,
    signalCloseSec: at,
    unitsPerLot: 10,
    candles: [...history, bar0, bar1],
  };
  const run = (
    opportunities: readonly ResearchOpportunity[],
    variants = defaultResearchVariants(),
  ) =>
    compareRiskVariants({
      dataset,
      opportunities,
      variants,
      startingCapitalPaise: 1000000,
    });
  it("runs all six named variants without manufacturing missing ATR/swing results", () => {
    const result = run([opportunity]);
    expect(result.dataset.classification).toBe("SYNTHETIC_TEST");
    expect(result.variants.map((v) => v.id)).toEqual([
      "fixed",
      "atr",
      "swing",
      "break-even",
      "trailing",
      "partial",
    ]);
    expect(result.variants[0]?.outcomes[0]).toMatchObject({
      status: "CLOSED",
      trade: { realizedNetPaise: 30000 },
    });
    expect(result.variants[1]?.outcomes[0]).toMatchObject({
      status: "STOP_UNAVAILABLE",
      detail: "INSUFFICIENT_HISTORY",
    });
    expect(result.variants[5]?.outcomes[0]).toMatchObject({
      status: "CLOSED",
      trade: { realizedNetPaise: 22000 },
    });
    expect(result.matchedOpportunityIds).toEqual([]);
    expect(result.variants.every((v) => v.matchedAnalytics === null)).toBe(
      true,
    );
  });
  it("uses matched cases and configurable fees, slippage and lot size", () => {
    const variants = standardRiskVariants({
      ...defaultTradeConfig(1),
      roundTripFeesPaise: 100,
      slipPerUnitPerFillPaise: 10,
    }).filter((v) => ["fixed", "partial"].includes(v.id));
    const result = run([opportunity], variants);
    expect(result.matchedOpportunityIds).toEqual(["a"]);
    expect(result.variants[0]?.matchedAnalytics?.netPaise).toBe(29500);
    expect(result.variants[1]?.matchedAnalytics?.netPaise).toBe(21500);
  });
  it("requires exact next opening and completed exit; missing bars stay incomplete", () => {
    const fixed = [defaultResearchVariants()[0]!];
    const missing = run(
      [{ ...opportunity, candles: [...history, bar1] }],
      fixed,
    );
    expect(missing.variants[0]?.outcomes[0]?.status).toBe("MISSING_ENTRY");
    const incomplete = run(
      [{ ...opportunity, candles: [...history, bar0] }],
      fixed,
    );
    expect(incomplete.variants[0]?.outcomes[0]?.status).toBe("INCOMPLETE");
    const gap = run(
      [
        {
          ...opportunity,
          candles: [...history, bar0, candle(2, 10700, 11500, 10600, 11500)],
        },
      ],
      fixed,
    );
    expect(gap.variants[0]?.outcomes[0]?.status).toBe("INCOMPLETE");
    expect(incomplete.variants[0]?.allClosedAnalytics).toBeNull();
  });
  it("prior closed trade is unchanged when future candles append", () => {
    const before = run([opportunity], [defaultResearchVariants()[0]!]);
    const after = run(
      [
        {
          ...opportunity,
          candles: [
            ...opportunity.candles,
            candle(2, 11500, 50000, 100, 30000),
          ],
        },
      ],
      [defaultResearchVariants()[0]!],
    );
    expect(before).toEqual(after);
  });
  it("rejects unlicensed data and duplicate IDs; reports invalid candle instead of a fill", () => {
    expect(() =>
      compareRiskVariants({
        dataset: { ...dataset, permittedForThisUse: false },
        opportunities: [opportunity],
        variants: defaultResearchVariants(),
        startingCapitalPaise: 1000,
      }),
    ).toThrow(RangeError);
    expect(() => run([opportunity, opportunity])).toThrow(RangeError);
    const bad = run(
      [
        {
          ...opportunity,
          candles: [...history, { ...bar0, contractId: "wrong" }, bar1],
        },
      ],
      [defaultResearchVariants()[0]!],
    );
    expect(bad.variants[0]?.outcomes[0]?.status).toBe("INVALID_DATA");
  });
  it("allows independently supplied custom ATR, swing, trailing and partial variants", () => {
    const base = defaultResearchVariants()[0]!;
    const variants: ResearchVariant[] = [
      {
        ...base,
        id: "atr3",
        initialStop: {
          minDistancePaise: 100,
          maxDistancePaise: 2000,
          method: { kind: "ATR", period: 3, multiplierBps: 10000 },
        },
      },
      {
        ...base,
        id: "swing1",
        initialStop: {
          minDistancePaise: 100,
          maxDistancePaise: 2000,
          method: { kind: "SWING", leftBars: 1, rightBars: 1, bufferPaise: 10 },
        },
      },
    ];
    // First bar low crosses both narrower adaptive stops.
    const result = run([opportunity], variants);
    expect(result.matchedOpportunityIds).toEqual(["a"]);
    expect(result.variants.map((v) => v.matchedAnalytics?.netPaise)).toEqual([
      -7800, -6200,
    ]);
  });
});
