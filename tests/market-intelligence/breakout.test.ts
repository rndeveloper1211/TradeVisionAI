import { describe, it, expect } from "vitest";
import {
  analyzeBreakout,
  prepareMarketData,
  type MarketConfig,
} from "../../src/shared/market-intelligence";
import {
  open,
  spot,
  breakoutCfg,
  candle,
  sideways,
  bullishBreak,
  bearishBreak,
  fakeBreak,
  attempt,
  breakAt,
} from "./fixtures";
const run = (
  rows = [...sideways(20), bullishBreak],
  a = attempt,
  side: 1 | -1 = 1,
  config: MarketConfig = breakoutCfg,
  reliable = true,
) => {
  const data = prepareMarketData(
    spot(rows, reliable),
    rows.at(-1)!.time + 60,
    config,
  );
  return analyzeBreakout(data, config, a, side, rows.at(-1)!.close);
};
describe("breakout quality (synthetic OHLC)", () => {
  it("quantifies true bullish close, candle shape, ATR-normalization and volume", () => {
    const a = run();
    expect(a.status).toBe("PASS");
    expect(a.distanceAtr).toBeCloseTo(2 / 3);
    expect(a.rangeAtr).toBeCloseTo(4.5 / 3);
    expect(a.bodyRatio).toBeCloseTo(4 / 4.5);
    expect(a.adverseWickRatio).toBeCloseTo(0.3 / 4.5);
    expect(a.volumeRatio).toBe(3);
    expect(a.volumeConfirmed).toBe(true);
    expect(a.strength).toBeGreaterThan(70);
    expect(a.higherAlignment).toBe("ALIGNED");
  });
  it("mirrors bearish breakout checks", () => {
    const a = run(
      [...sideways(20), bearishBreak],
      { ...attempt, level: { ...attempt.level, price: 999 } },
      -1,
    );
    expect(a.status).toBe("PASS");
    expect(a.distanceAtr).toBeCloseTo(4 / 3);
    expect(a.higherAlignment).toBe("ALIGNED");
  });
  it("rejects wick-only fake break and recognizes a sweep in opposite direction", () => {
    const a = run([...sideways(20), fakeBreak]);
    expect(a.status).toBe("REJECTED");
    expect(a.liquiditySweep).toBe(true);
    expect(a.reasons).toContain("LIQUIDITY_SWEEP_FAILED_BREAKOUT");
    expect(a.reasons).toContain("ADVERSE_WICK_REJECTION");
    const b = run(
      [...sideways(20), fakeBreak],
      { ...attempt, kind: "SWEEP_REVERSAL" },
      -1,
    );
    expect(b.status).toBe("PASS");
    expect(b.liquiditySweep).toBe(true);
    expect(b.sweepDepthAtr).toBe(1);
  });
  it("rejects weak body / range / distance with explicit reasons", () => {
    const b = candle(20, 1002, 1002.3, 1001.9, 1002.1);
    const result = run([...sideways(20), b]);
    expect(result.reasons).toEqual(
      expect.arrayContaining([
        "WEAK_BREAKOUT_BODY",
        "WEAK_BREAKOUT_RANGE",
        "WEAK_BREAKOUT_DISTANCE",
      ]),
    );
  });
  it("requires distinct retest and confirming completed candle, not a future high", () => {
    const retest = { ...attempt, requireRetest: true };
    const first = [...sideways(20), bullishBreak];
    expect(run(first, retest)).toMatchObject({
      status: "PENDING",
      retest: "PENDING",
    });
    const touched = [...first, candle(21, 1004, 1004.2, 1001.8, 1002.4)];
    expect(run(touched, retest).reasons).toContain(
      "WAITING_FOR_RETEST_CONFIRMATION",
    );
    const done = [...touched, candle(22, 1002.4, 1005.2, 1002.3, 1005)];
    expect(run(done, retest)).toMatchObject({
      status: "PASS",
      retest: "CONFIRMED",
    });
    const data = prepareMarketData(spot(done), breakAt + 60, breakoutCfg);
    expect(analyzeBreakout(data, breakoutCfg, retest, 1, 1002.4).status).toBe(
      "PENDING",
    );
  });
  it("rejects a deep retest and break back inside", () => {
    const rows = [
      ...sideways(20),
      bullishBreak,
      candle(21, 1004, 1004.2, 999.8, 1000.9),
    ];
    const result = run(rows, { ...attempt, requireRetest: true });
    expect(result.reasons).toContain("RETEST_TOO_DEEP");
    expect(result.reasons).toContain("BREAKOUT_FOLLOW_THROUGH_FAILED");
    expect(result.followThrough).toBe("FAILED");
  });
  it("follow-through is pending until enough completed bars and requires minimum move", () => {
    const config = {
      ...breakoutCfg,
      breakout: {
        ...breakoutCfg.breakout,
        followThroughBars: 1,
        minFollowThroughAtr: 0.2,
      },
    };
    expect(run(undefined, attempt, 1, config).followThrough).toBe("PENDING");
    expect(
      run(
        [...sideways(20), bullishBreak, candle(21, 1004, 1005.2, 1003.8, 1005)],
        attempt,
        1,
        config,
      ).followThrough,
    ).toBe("CONFIRMED");
    expect(
      run(
        [
          ...sideways(20),
          bullishBreak,
          candle(21, 1004, 1004.2, 1003.8, 1004.1),
        ],
        attempt,
        1,
        config,
      ).reasons,
    ).toContain("INSUFFICIENT_FOLLOW_THROUGH");
  });
  it("identifies excessive extension and nearby opposing levels known at decision", () => {
    const far = candle(20, 1000, 1010.2, 999.8, 1010);
    expect(run([...sideways(20), far]).reasons).toContain(
      "EXCESSIVE_ENTRY_EXTENSION",
    );
    const near = {
      ...attempt,
      opposingLevels: [{ price: 1004.1, knownSec: breakAt }],
    };
    expect(run(undefined, near).reasons).toContain("NEARBY_OPPOSING_LEVEL");
    const future = {
      ...attempt,
      opposingLevels: [{ price: 1004.1, knownSec: breakAt + 60 }],
    };
    expect(run(undefined, future)).toEqual(run());
  });
  it("does not invent volume confirmation when unavailable, can require it", () => {
    expect(run(undefined, attempt, 1, breakoutCfg, false)).toMatchObject({
      status: "PASS",
      volumeRatio: null,
      volumeConfirmed: null,
    });
    const strict = {
      ...breakoutCfg,
      breakout: {
        ...breakoutCfg.breakout,
        requireVolume: true,
        minVolumeRatio: 4,
      },
    };
    expect(run(undefined, attempt, 1, strict).reasons).toContain(
      "VOLUME_NOT_CONFIRMED",
    );
    expect(run(undefined, attempt, 1, strict, false).reasons).toContain(
      "RELIABLE_VOLUME_UNAVAILABLE",
    );
  });
  it("requires explicitly configured higher timeframe alignment", () => {
    const strict = {
      ...breakoutCfg,
      higherMinutes: 30,
      breakout: { ...breakoutCfg.breakout, requireHigherAlignment: true },
    };
    expect(run(undefined, attempt, 1, strict).reasons).toContain(
      "HIGHER_TIMEFRAME_UNAVAILABLE",
    );
    const strict3 = {
      ...breakoutCfg,
      breakout: { ...breakoutCfg.breakout, requireHigherAlignment: true },
    };
    expect(run(undefined, attempt, 1, strict3).status).toBe("PASS");
  });
  it("rejects future/unconfirmed references, invalid geometry and expired attempt", () => {
    expect(
      run(undefined, {
        ...attempt,
        level: { ...attempt.level, knownSec: breakAt },
      }).reasons,
    ).toContain("LEVEL_NOT_KNOWN_BEFORE_BREAKOUT");
    expect(
      run(undefined, { ...attempt, breakoutCloseSec: breakAt + 60 }).status,
    ).toBe("UNAVAILABLE");
    expect(
      run(undefined, { ...attempt, level: { price: 0, knownSec: open } })
        .status,
    ).toBe("UNAVAILABLE");
    const long = [
      ...sideways(20),
      bullishBreak,
      ...Array.from({ length: 21 }, (_, i) =>
        candle(21 + i, 1004, 1004.2, 1003.8, 1004),
      ),
    ];
    expect(run(long).reasons).toContain("BREAKOUT_REFERENCE_EXPIRED");
  });
});

it("does not overlook a later deep retest after an earlier valid confirmation", () => {
  const bars = [
    ...sideways(20),
    bullishBreak,
    candle(21, 1004, 1004.2, 1001.8, 1002.4),
    candle(22, 1002.4, 1005.2, 1002.3, 1005),
    candle(23, 1005, 1005.1, 999, 1003),
  ];
  expect(run(bars, { ...attempt, requireRetest: true }).reasons).toContain(
    "RETEST_TOO_DEEP",
  );
});

it("reports opposed completed higher candle instead of using a forming aligned higher bar", () => {
  const strict = {
    ...breakoutCfg,
    higherMinutes: 5,
    breakout: { ...breakoutCfg.breakout, requireHigherAlignment: true },
  };
  const result = run(undefined, attempt, 1, strict);
  expect(result.higherAlignment).toBe("OPPOSED");
  expect(result.reasons).toContain("HIGHER_TIMEFRAME_NOT_ALIGNED");
});
