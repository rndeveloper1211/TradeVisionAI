import { describe, it, expect } from "vitest";
import { aggregate } from "../../src/shared/research/indicators";
import {
  prepareMarketData,
  frameAt,
  evaluateMarketIntelligence,
  replayMarketIntelligence,
  type SpotInput,
} from "../../src/shared/market-intelligence";
import {
  open,
  spot,
  trend,
  sideways,
  candle,
  cfg,
  breakoutCfg,
  bullishBreak,
  breakAt,
  signal,
  attempt,
} from "./fixtures";

describe("multi-timeframe clock and data integrity", () => {
  const config = {
    ...cfg,
    primaryMinutes: 5,
    lowerMinutes: 1,
    higherMinutes: 15,
    additionalMinutes: [3, 30, 60, 75],
  };
  it("aggregates 1,3,5,15,30,60,75 minute candles aligned to 09:15 IST", () => {
    const rows = trend(100);
    const data = prepareMarketData(spot(rows), open + 90 * 60, config);
    expect(data.status).toBe("READY");
    for (const m of [1, 3, 5, 15, 30, 60, 75]) {
      const frame = frameAt(data, m)!;
      expect(frame.status).toBe("READY");
      expect(frame.latestCloseSec).toBe(open + Math.floor(90 / m) * m * 60);
      expect(frame.bars.length).toBe(Math.floor(90 / m));
      const first = frame.bars[0]!;
      expect(first.time).toBe(open);
      expect(first.open).toBe(rows[0]!.open);
      expect(first.close).toBe(rows[m - 1]!.close);
      expect(first.volume).toBe(m * 100);
    }
  });
  it("does not use a higher candle until all its minutes close", () => {
    const rows = trend(30);
    const before = prepareMarketData(spot(rows), open + 10 * 60, config);
    expect(frameAt(before, 15)?.status).toBe("INSUFFICIENT_DATA");
    expect(frameAt(before, 15)?.bias).toBe("NEUTRAL");
    const first = prepareMarketData(spot(rows), open + 15 * 60, config);
    expect(frameAt(first, 15)?.latestCloseSec).toBe(open + 15 * 60);
    const partial = prepareMarketData(spot(rows), open + 20 * 60, config);
    expect(frameAt(partial, 15)?.bars).toEqual(frameAt(first, 15)?.bars);
  });
  it("never substitutes future OHLC or developing prices, including during repeated polls", () => {
    const rows = trend(30);
    const decision = open + 20 * 60;
    const baseline = prepareMarketData(
      spot(rows.slice(0, 20)),
      decision,
      config,
    );
    const appended = [
      ...rows.slice(0, 20),
      { ...rows[20]!, high: NaN, volume: -5 },
      ...rows.slice(21),
    ];
    expect(prepareMarketData(spot(appended), decision + 20, config)).toEqual(
      baseline,
    );
  });
  it("supports a verified 5m source without fabricating 1m or 3m candles", () => {
    const data = prepareMarketData(
      spot(aggregate(trend(45), 5), true, 5),
      open + 45 * 60,
      config,
    );
    expect(data.status).toBe("READY");
    expect(frameAt(data, 1)?.status).toBe("INSUFFICIENT_DATA");
    expect(frameAt(data, 3)?.status).toBe("INSUFFICIENT_DATA");
    expect(frameAt(data, 15)?.status).toBe("READY");
    expect(
      prepareMarketData(
        spot(aggregate(trend(45), 3), true, 3),
        open + 45 * 60,
        config,
      ).status,
    ).toBe("INVALID_DATA");
  });
  it("recognizes stale latest, missing interior, duplicate and invalid price candles", () => {
    const rows = trend(30),
      decision = open + 30 * 60;
    expect(
      prepareMarketData(spot(rows.slice(0, -1)), decision, cfg).status,
    ).toBe("STALE_CANDLES");
    expect(
      prepareMarketData(spot(rows.filter((_, i) => i !== 10)), decision, cfg)
        .status,
    ).toBe("MISSING_CANDLES");
    expect(
      prepareMarketData(spot([...rows, rows[10]!]), decision, cfg).status,
    ).toBe("INVALID_DATA");
    const invalid = [...rows];
    invalid[10] = { ...invalid[10]!, low: invalid[10]!.high + 1 };
    expect(prepareMarketData(spot(invalid), decision, cfg).status).toBe(
      "INVALID_DATA",
    );
    const misaligned = [...rows];
    misaligned[10] = { ...misaligned[10]!, time: misaligned[10]!.time + 1 };
    expect(prepareMarketData(spot(misaligned), decision, cfg).status).toBe(
      "INVALID_DATA",
    );
    expect(prepareMarketData(spot(rows), decision + 31, cfg).status).toBe(
      "STALE_CANDLES",
    );
  });
  it("does not use prior session partial data to fill a missing session or create a gap", () => {
    const prior = trend(375, 1, open - 86400);
    const now = trend(5, 1, open, prior.at(-1)!.close + 5);
    const contiguous = prepareMarketData(
      spot([...prior, ...now]),
      open + 5 * 60,
      cfg,
    );
    expect(contiguous.priorSessionClose).toBe(prior.at(-1)!.close);
    expect(frameAt(contiguous, 1)?.bars.length).toBe(380);
    const incomplete = prepareMarketData(
      spot([...prior.slice(1), ...now]),
      open + 5 * 60,
      cfg,
    );
    expect(incomplete.priorSessionClose).toBeNull();
    expect(frameAt(incomplete, 1)?.bars.length).toBe(5);
  });
  it("allows Friday to Monday but withholds incomplete weekday/holiday history and weekend signals", () => {
    const mon = Date.parse("2025-01-06T09:15:00+05:30") / 1000;
    const fri = mon - 3 * 86400;
    const rows = [...trend(375, 1, fri), ...trend(30, 1, mon)];
    expect(
      prepareMarketData(spot(rows), mon + 30 * 60, cfg).priorSessionClose,
    ).not.toBeNull();
    expect(
      prepareMarketData(spot(rows), mon - 86400 + 30 * 60, cfg).status,
    ).toBe("OUTSIDE_SESSION");
    expect(prepareMarketData(spot(rows), mon - 1, cfg).status).toBe(
      "OUTSIDE_SESSION",
    );
  });
  it("rejects a spot-label mismatch and never borrows untrusted volume", () => {
    const rows = trend(30);
    expect(() =>
      prepareMarketData(
        { ...spot(rows), kind: "OPTION_PREMIUM" } as unknown as SpotInput,
        open + 30 * 60,
        cfg,
      ),
    ).toThrow(RangeError);
    expect(
      prepareMarketData(spot(rows, false), open + 30 * 60, cfg)
        .sessionVolumeReliable,
    ).toBe(false);
    const bad = [...rows];
    bad[3] = { ...bad[3]!, volume: -1 };
    const data = prepareMarketData(spot(bad), open + 30 * 60, cfg);
    expect(data.status).toBe("READY");
    expect(data.sessionVolumeReliable).toBe(false);
    expect(frameAt(data, 3)?.volumeReliable).toBe(false);
  });
  it("does not authorize new entries at session close", () => {
    const result = evaluateMarketIntelligence({
      spot: spot(trend(375)),
      asOfSec: open + 375 * 60,
      config: cfg,
      signals: [],
    });
    expect(result.eligibleStrategies).toEqual([]);
    expect(
      result.selection.eligibility.every((x) =>
        x.reasons.includes("SESSION_ENTRY_CLOSED"),
      ),
    ).toBe(true);
  });
});
describe("sequential replay consistency", () => {
  const data = [
    ...sideways(20),
    bullishBreak,
    candle(21, 1004, 1005.2, 1003.5, 1005),
    candle(22, 1005, 1005.5, 1001.1, 1001.4),
    ...trend(20, -1, open + 23 * 60, 1001.4),
  ];
  const steps = Array.from({ length: 25 }, (_, i) => ({
    asOfSec: open + (i + 16) * 60,
    signals:
      i === 5
        ? [signal("Intraday Momentum Breakout", 1, breakAt, 1004, attempt)]
        : [],
  }));
  it("identical prefix-by-prefix decision, state and scores with full future tape", () => {
    const entire = replayMarketIntelligence(
      { spot: spot(data), config: breakoutCfg },
      steps,
    );
    let previous;
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i]!;
      const prefix = data.filter((b) => b.time + 60 <= step.asOfSec);
      const separate = evaluateMarketIntelligence({
        spot: spot(prefix),
        config: breakoutCfg,
        ...step,
        previous,
      });
      expect(separate).toEqual(entire[i]);
      previous = separate.nextState;
    }
    expect(
      replayMarketIntelligence(
        { spot: spot(data), config: breakoutCfg },
        steps,
      ),
    ).toEqual(entire);
  });
  it("rejects non-increasing replay inputs and stream state reuse", () => {
    expect(() =>
      replayMarketIntelligence({ spot: spot(data), config: cfg }, [
        steps[1]!,
        steps[0]!,
      ]),
    ).toThrow(RangeError);
    const r = evaluateMarketIntelligence({
      spot: spot(data),
      config: cfg,
      ...steps[5]!,
    });
    expect(() =>
      evaluateMarketIntelligence({
        spot: { ...spot(data), instrumentId: "OTHER" },
        config: cfg,
        ...steps[6]!,
        previous: r.nextState,
      }),
    ).toThrow(RangeError);
  });
});

it("preserves sealed regime and pending counts during a late intrabar poll", () => {
  const config = {
    ...cfg,
    primaryMinutes: 5,
    lowerMinutes: 1,
    higherMinutes: 15,
  };
  const bars = trend(130);
  const t = open + 120 * 60;
  const first = evaluateMarketIntelligence({
    spot: spot(bars),
    config,
    asOfSec: t,
    signals: [],
  });
  expect(first.dataQuality.status).toBe("READY");
  const late = evaluateMarketIntelligence({
    spot: spot(bars),
    config,
    asOfSec: t + 60,
    signals: [],
    previous: first.nextState,
  });
  expect(late.dataQuality.status).toBe("STALE_CANDLES");
  expect(late.selection.decision).toBe("NO_TRADE");
  expect(late.noTradeReasons).toContain("DECISION_LAG_EXCEEDED");
  expect(late.regimeState).toEqual(first.regimeState);
  const expected = evaluateMarketIntelligence({
    spot: spot(bars),
    config,
    asOfSec: t + 300,
    signals: [],
    previous: first.nextState,
  });
  const after = evaluateMarketIntelligence({
    spot: spot(bars),
    config,
    asOfSec: t + 300,
    signals: [],
    previous: late.nextState,
  });
  expect(after).toEqual(expected);
});
