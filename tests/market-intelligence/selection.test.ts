import { describe, it, expect } from "vitest";
import { modules } from "../../src/shared/research/engine";
import { defaults } from "../../src/shared/research/config";
import {
  evaluateMarketIntelligence,
  strategyNames,
  defaultStrategyRules,
  fromResearchSignal,
  deriveResearchBreakout,
  prepareMarketData,
  selectStrategies,
  observeRegime,
  advanceRegime,
  type CandidateSignal,
  type StrategyRule,
} from "../../src/shared/market-intelligence";
import {
  open,
  spot,
  cfg,
  sideways,
  trend,
  candle,
  breakAt,
  bullishBreak,
  breakoutCfg,
  attempt,
  signal,
} from "./fixtures";
const rows = [...sideways(20), bullishBreak];
const momentum = signal(
  "Intraday Momentum Breakout",
  1,
  breakAt,
  1004,
  attempt,
);
const orb = signal("15 Minute ORB + Retest", 1, breakAt, 1004, attempt);
const run = (
  signals: readonly CandidateSignal[],
  config = breakoutCfg,
  bars = rows,
  reliable = true,
) =>
  evaluateMarketIntelligence({
    spot: spot(bars, reliable),
    asOfSec: bars.at(-1)!.time + 60,
    signals,
    config,
  });

describe("strategy eligibility and reference screening", () => {
  it("covers exactly all ten existing strategy contracts", () => {
    expect(strategyNames).toEqual(modules.map((m) => m.name));
    const r = run([]);
    expect(r.selection.eligibility).toHaveLength(10);
    expect(r.eligibleStrategies).toContain("Intraday Momentum Breakout");
    expect(r.eligibleStrategies).toContain("Volatility Compression Breakout");
    expect(
      r.rejectedStrategies.find(
        (x) => x.strategy === "PDH/PDL Breakout + Retest",
      )?.reasons,
    ).toContain("COMPLETE_PRIOR_SESSION_REQUIRED");
    expect(r.noTradeReasons).toContain("NO_CONFIRMED_SIGNALS");
  });
  it("selects only current confirmed spot references with valid evidence and geometry", () => {
    const r = run([momentum]);
    expect(r.selection.decision).toBe("SELECT");
    expect(r.selection.selected?.strategy).toBe(momentum.strategy);
    expect(r.setupQualityScore).toBeGreaterThanOrEqual(35);
    expect(r.setupQualityScore).toBeLessThanOrEqual(100);
    expect(r.selection.selected?.rewardRisk).toBe(3);
    expect(r.selection.selected?.breakout?.status).toBe("PASS");
    expect(r.selection.selected?.components).toMatchObject({
      regime: 1,
      rewardRisk: 1,
      volume: 1,
    });
  });
  it("reports absent context, wrong instrument, future/stale signal and invalid geometry", () => {
    const cases: [Partial<CandidateSignal>, string][] = [
      [{ breakout: undefined }, "VERIFIED_BREAKOUT_CONTEXT_REQUIRED"],
      [{ instrumentId: "OTHER" }, "INVALID_OR_STALE_SIGNAL_REFERENCE"],
      [{ timeframeMinutes: 3 }, "INVALID_OR_STALE_SIGNAL_REFERENCE"],
      [{ confirmed: breakAt + 60 }, "INVALID_OR_STALE_SIGNAL_REFERENCE"],
      [{ confirmed: breakAt - 60 }, "INVALID_OR_STALE_SIGNAL_REFERENCE"],
      [{ entry: 1003 }, "INVALID_OR_STALE_SIGNAL_REFERENCE"],
      [{ stop: 1005 }, "INVALID_REWARD_RISK"],
      [{ target: 1005 }, "REWARD_RISK_BELOW_MINIMUM"],
      [{ strategy: "not an existing strategy" }, "UNKNOWN_STRATEGY"],
      [{ side: -1, stop: 1005, target: 1001 }, "REGIME_DIRECTION_CONFLICT"],
    ];
    for (const [patch, reason] of cases) {
      const r = run([{ ...momentum, ...patch }]);
      expect(r.selection.decision, reason).toBe("NO_TRADE");
      expect(r.selection.candidates[0]?.reasons, reason).toContain(reason);
    }
  });
  it("does not assign score during indicator warmup", () => {
    const bars = trend(4);
    const s = signal(
      "Intraday Momentum Breakout",
      1,
      open + 240,
      bars.at(-1)!.close,
    );
    const r = run([s], cfg, bars);
    expect(r.selection.decision).toBe("NO_TRADE");
    expect(r.selection.candidates[0]?.score).toBeNull();
    expect(r.setupQualityScore).toBeNull();
  });
  it("withholds high volatility by default and exposes rule reasons", () => {
    const config = {
      ...breakoutCfg,
      selection: { ...breakoutCfg.selection, allowHighVolatility: false },
    };
    const r = run([momentum], config);
    expect(r.volatility).toBe("HIGH_VOLATILITY");
    expect(r.selection.decision).toBe("NO_TRADE");
    expect(r.selection.candidates[0]?.reasons).toContain(
      "HIGH_VOLATILITY_VETO",
    );
    expect(run([], config).noTradeReasons).toContain("HIGH_VOLATILITY_VETO");
  });
  it("withholds pending transition and requires lower/higher data for SMC", () => {
    const data = prepareMarketData(spot(rows), breakAt, breakoutCfg);
    const observation = observeRegime(data, breakoutCfg);
    const regimeState = advanceRegime(undefined, observation, breakoutCfg);
    const pending = {
      ...regimeState,
      pending: observation.raw,
      pendingCount: 1,
    };
    const a = selectStrategies({
      data,
      observation,
      regimeState: pending,
      config: breakoutCfg,
      signals: [momentum],
    });
    expect(a.noTradeReasons).toContain("REGIME_TRANSITION_PENDING");
    const longFrame = { ...breakoutCfg, higherMinutes: 75 };
    const r = run(
      [signal("SMC FVG + Order Block", 1, breakAt, 1004)],
      longFrame,
    );
    expect(r.selection.candidates[0]?.reasons).toContain(
      "MULTI_TIMEFRAME_DATA_UNAVAILABLE",
    );
  });
  it("requires reliable session volume for VWAP and never awards a missing volume score", () => {
    const trusted = run([momentum]);
    const untrusted = run([momentum], breakoutCfg, rows, false);
    expect(untrusted.selection.candidates[0]?.components?.volume).toBeNull();
    expect(untrusted.selection.candidates[0]?.score).toBeLessThan(
      trusted.selection.candidates[0]!.score!,
    );
    expect(untrusted.eligibleStrategies).not.toContain("VWAP Trend Pullback");
    const v = run(
      [signal("VWAP Trend Pullback", 1, breakAt, 1004)],
      breakoutCfg,
      rows,
      false,
    );
    expect(v.selection.candidates[0]?.reasons).toContain(
      "RELIABLE_VOLUME_UNAVAILABLE",
    );
  });
  it("provides regime suitability for mean reversion and sweep in sideways / not strong trend", () => {
    const s = run([], cfg, sideways(30));
    expect(s.eligibleStrategies).toContain("VWAP Mean Reversion");
    expect(s.eligibleStrategies).toContain("Liquidity Sweep + CHoCH");
    expect(s.eligibleStrategies).toContain("Opening Range Fake Breakout");
    expect(s.eligibleStrategies).not.toContain("Intraday Momentum Breakout");
    const t = run([], cfg, trend(40));
    expect(t.eligibleStrategies).toContain("Intraday Momentum Breakout");
    expect(t.eligibleStrategies).not.toContain("VWAP Mean Reversion");
    expect(t.eligibleStrategies).not.toContain("Opening Range Fake Breakout");
  });
  it("allows validated strategy policy overrides without changing existing modules", () => {
    const gate: StrategyRule = {
      ...defaultStrategyRules["Intraday Momentum Breakout"],
      trends: [],
      extraRegimes: [],
    };
    const r = evaluateMarketIntelligence({
      spot: spot(rows),
      asOfSec: breakAt,
      config: breakoutCfg,
      signals: [momentum],
      rules: { "Intraday Momentum Breakout": gate },
    });
    expect(r.selection.decision).toBe("NO_TRADE");
    expect(r.selection.candidates[0]?.reasons).toContain("REGIME_NOT_SUITABLE");
  });
  it("adapts reference signals and derives exact momentum and ORB level from actual research parameters", () => {
    const settings = {
      ...defaults,
      primary: 1 as const,
      confirmation: 1 as const,
      higher: 3 as const,
      openingMinutes: 15,
      directOrb: true,
      rangeLookback: 5,
    };
    const ref = fromResearchSignal(
      { ...momentum, execution: { time: breakAt, price: 999999 } },
      momentum.instrumentId,
      1,
    );
    expect(ref).not.toHaveProperty("execution");
    const data = prepareMarketData(spot(rows), breakAt, breakoutCfg);
    expect(
      deriveResearchBreakout(ref, data, breakoutCfg, settings),
    ).toMatchObject({
      level: { price: 1002, knownSec: open + 20 * 60 },
      breakoutCloseSec: breakAt,
    });
    expect(
      deriveResearchBreakout(
        { ...orb, breakout: undefined },
        data,
        breakoutCfg,
        settings,
      ),
    ).toMatchObject({
      level: { price: 1002, knownSec: open + 15 * 60 },
      requireRetest: false,
    });
    const r = evaluateMarketIntelligence({
      spot: spot(rows),
      asOfSec: breakAt,
      config: breakoutCfg,
      signals: [ref],
      researchSettings: settings,
    });
    expect(r.selection.decision).toBe("SELECT");
    expect(() =>
      evaluateMarketIntelligence({
        spot: spot(rows),
        asOfSec: breakAt,
        config: breakoutCfg,
        signals: [ref],
        researchSettings: defaults,
      }),
    ).toThrow(RangeError);
  });
});

describe("selection ranking, conflict resolution and idempotence", () => {
  it("ranks same-direction candidates, suppresses correlated signals without score boost", () => {
    const weaker = { ...orb, target: 1006 };
    const single = run([momentum]);
    const multi = run([weaker, momentum]);
    expect(multi.selection.selected?.strategy).toBe(momentum.strategy);
    expect(multi.setupQualityScore).toBe(single.setupQualityScore);
    expect(multi.selection.ranking).toHaveLength(2);
    expect(multi.selection.correlatedGroups).toHaveLength(1);
    expect(
      multi.selection.candidates.find((x) => x.strategy === orb.strategy)
        ?.reasons,
    ).toContain("CORRELATED_SIGNAL_SUPPRESSED");
    expect(run([momentum, weaker])).toEqual(multi);
  });
  it("does not count several correlated strategies as extra independent evidence", () => {
    const other = signal("Big Bar + EMA 9/15", 1, breakAt, 1004, attempt);
    const one = run([momentum]);
    const many = run([momentum, orb, other]);
    expect(many.setupQualityScore).toBe(one.setupQualityScore);
    expect(many.selection.correlatedGroups[0]).toHaveLength(3);
    expect(many.selection.candidates.filter((x) => x.eligible)).toHaveLength(1);
  });
  it("rejects duplicate records, including key collisions with different geometry, independent of input ordering", () => {
    const changed = { ...momentum, target: 1008 };
    const a = run([momentum, changed]);
    expect(a.selection.decision).toBe("NO_TRADE");
    expect(a.selection.candidates[0]?.reasons).toContain(
      "DUPLICATE_SIGNAL_IN_BATCH",
    );
    expect(run([changed, momentum])).toEqual(a);
  });
  it("uses conflict margin, not signal counts, for opposite sides", () => {
    const bars = sideways(30),
      t = open + 30 * 60,
      entry = bars.at(-1)!.close;
    const config = {
      ...cfg,
      selection: {
        ...cfg.selection,
        minScore: 0,
        weights: { regime: 0, priceAction: 0, rewardRisk: 100, volume: 0 },
        conflictMargin: 10,
      },
    };
    const long = signal("VWAP Mean Reversion", 1, t, entry);
    const short = signal("Liquidity Sweep + CHoCH", -1, t, entry, {
      kind: "SWEEP_REVERSAL",
      level: { price: 1001, knownSec: t - 60 },
      breakoutCloseSec: t,
      requireRetest: false,
    });
    const ambiguous = run([long, short], config, bars);
    expect(ambiguous.selection.decision).toBe("NO_TRADE");
    expect(ambiguous.noTradeReasons).toContain(
      "CONFLICTING_SIGNALS_NO_CLEAR_LEADER",
    );
    const clear = run([long, { ...short, target: entry - 1.5 }], config, bars);
    expect(clear.selection.selected?.side).toBe(1);
    expect(
      clear.selection.candidates.find((x) => x.side === -1)?.reasons,
    ).toContain("OPPOSING_SIGNAL_LOWER_RANK");
  });
  it("rejects repeated poll, repeated setup and recent correlated signal on a new candle", () => {
    const first = run([momentum]);
    const duplicate = evaluateMarketIntelligence({
      spot: spot(rows),
      asOfSec: breakAt,
      signals: [momentum],
      config: breakoutCfg,
      previous: first.nextState,
    });
    expect(duplicate.selection.decision).toBe("NO_TRADE");
    expect(duplicate.noTradeReasons).toContain("DECISION_ALREADY_PROCESSED");
    const nextBars = [...rows, candle(21, 1004, 1004.8, 1003.8, 1004.5)];
    const nextTime = breakAt + 60;
    const repeated = {
      ...signal(momentum.strategy, 1, nextTime, 1004.5, attempt),
      detected: momentum.detected,
    };
    const correlated = signal(orb.strategy, 1, nextTime, 1004.5, attempt);
    const next = evaluateMarketIntelligence({
      spot: spot(nextBars),
      asOfSec: nextTime,
      signals: [repeated, correlated],
      config: {
        ...breakoutCfg,
        selection: { ...breakoutCfg.selection, allowPendingTransition: true },
      },
      previous: first.nextState,
    });
    expect(next.selection.decision).toBe("NO_TRADE");
    expect(
      next.selection.candidates.find((x) => x.strategy === momentum.strategy)
        ?.reasons,
    ).toContain("DUPLICATE_SIGNAL_OR_SETUP");
    expect(
      next.selection.candidates.find((x) => x.strategy === orb.strategy)
        ?.reasons,
    ).toContain("CORRELATED_WITH_RECENT_SELECTION");
  });
  it("applies configurable 0-100 score threshold and reports all reasons", () => {
    const r = run([momentum], {
      ...breakoutCfg,
      selection: { ...breakoutCfg.selection, minScore: 100 },
    });
    expect(r.selection.decision).toBe("NO_TRADE");
    expect(r.selection.candidates[0]?.reasons).toContain(
      "SETUP_SCORE_BELOW_MINIMUM",
    );
    expect(r.noTradeReasons).toContain("SETUP_SCORE_BELOW_MINIMUM");
  });
});

it("uses VWAP deviation direction without treating it as another independent vote", () => {
  const bars = sideways(30),
    entry = bars.at(-1)!.close,
    t = open + 30 * 60;
  const wrong = run([signal("VWAP Mean Reversion", -1, t, entry)], cfg, bars);
  expect(wrong.selection.candidates[0]?.reasons).toContain(
    "VWAP_NOT_AHEAD_OF_ENTRY",
  );
  const right = run([signal("VWAP Mean Reversion", 1, t, entry)], cfg, bars);
  expect(right.selection.candidates[0]?.reasons).not.toContain(
    "VWAP_NOT_AHEAD_OF_ENTRY",
  );
});
