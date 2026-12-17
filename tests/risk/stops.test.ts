import { describe, expect, it } from "vitest";
import {
  initialStop,
  validateInitialStop,
  wilderAtrPaise,
  type StopMethod,
  tightenStop,
  type TrailConfig,
  completedPremiumHistory,
  parsePremiumCsv,
  type PremiumCandle,
} from "../../src/shared/risk";
import { at, candle, contractId, history } from "./fixtures";

const stop = (
  method: StopMethod,
  bars = history,
  asOfSec = at,
  min = 100,
  max = 2000,
) =>
  initialStop({
    contractId,
    entryPaise: 10000,
    asOfSec,
    history: bars,
    config: { method, minDistancePaise: min, maxDistancePaise: max },
  });
describe("dynamic premium stop", () => {
  it("matches the fixed default and min/max clamps", () => {
    expect(stop({ kind: "FIXED", distancePaise: 500 })).toMatchObject({
      allowed: true,
      stopPaise: 9500,
      clamped: false,
    });
    expect(stop({ kind: "FIXED", distancePaise: 50 })).toMatchObject({
      allowed: true,
      stopPaise: 9900,
      clamped: true,
    });
    expect(stop({ kind: "FIXED", distancePaise: 5000 })).toMatchObject({
      allowed: true,
      stopPaise: 8000,
      clamped: true,
    });
  });
  it("uses Wilder ATR with a conservative integer ceil at each update", () => {
    expect(wilderAtrPaise(history, 3)).toBe(390);
    expect(
      stop({ kind: "ATR", period: 3, multiplierBps: 20000 }),
    ).toMatchObject({ allowed: true, stopPaise: 9220, rawDistancePaise: 780 });
  });
  it("includes gap from prior completed close in true range", () => {
    const bars = [
      candle(-2, 100, 110, 90, 100),
      candle(-1, 200, 210, 195, 205),
    ];
    expect(wilderAtrPaise(bars, 2)).toBe(65);
  });
  it("adjusts fixed distance by current/reference premium ATR", () => {
    expect(
      stop({
        kind: "VOLATILITY",
        period: 3,
        baseDistancePaise: 500,
        referenceAtrPaise: 400,
      }),
    ).toMatchObject({ allowed: true, rawDistancePaise: 488, stopPaise: 9512 });
  });
  it("requires a confirmed strict swing, not a future right-hand bar", () => {
    const method = {
      kind: "SWING",
      leftBars: 1,
      rightBars: 1,
      bufferPaise: 10,
    } as const;
    expect(stop(method, history, at - 60)).toEqual({
      allowed: false,
      reason: "NO_CONFIRMED_SWING",
    });
    expect(stop(method)).toMatchObject({
      allowed: true,
      stopPaise: 9690,
      pivotOpenSec: at - 120,
      confirmedSec: at,
    });
    expect(stop(method, history, at, 100, 300)).toEqual({
      allowed: false,
      reason: "INVALID_STOP",
    });
  });
  it("does not accept equal-low pivots", () => {
    const tied = [
      candle(-3, 10000, 10100, 9800, 10000),
      candle(-2, 10000, 10100, 9700, 10000),
      candle(-1, 10000, 10100, 9700, 10000),
    ];
    expect(
      stop({ kind: "SWING", leftBars: 1, rightBars: 1, bufferPaise: 0 }, tied),
    ).toEqual({ allowed: false, reason: "NO_CONFIRMED_SWING" });
  });
  it("resets warmup after missing or stale data", () => {
    const method = { kind: "ATR", period: 3, multiplierBps: 10000 } as const;
    expect(stop(method, history.slice(0, 2))).toEqual({
      allowed: false,
      reason: "INSUFFICIENT_HISTORY",
    });
    expect(stop(method, [history[0]!, history[2]!, history[3]!])).toEqual({
      allowed: false,
      reason: "INSUFFICIENT_HISTORY",
    });
  });
  it("ignores a developing candle and a later extreme without repainting", () => {
    const method = { kind: "ATR", period: 3, multiplierBps: 10000 } as const;
    const future = candle(0, 10000, 50000, 100, 40000);
    expect(stop(method, [...history, future])).toEqual(stop(method));
    expect(
      completedPremiumHistory([...history, future], contractId, at + 30),
    ).toEqual([]);
  });
  it("rejects spot, another option contract, invalid OHLC and unsorted bars", () => {
    for (const bad of [
      { ...history[3]!, kind: "SPOT" } as unknown as PremiumCandle,
      { ...history[3]!, contractId: "different" },
      { ...history[3]!, highPaise: 1 },
      { ...history[3]!, openPaise: 0 },
      { ...history[3]!, closePaise: 9999.5 },
    ])
      expect(() =>
        stop({ kind: "FIXED", distancePaise: 500 }, [
          ...history.slice(0, 3),
          bad,
        ]),
      ).toThrow(RangeError);
    expect(() =>
      stop({ kind: "FIXED", distancePaise: 500 }, [history[3]!, history[2]!]),
    ).toThrow(RangeError);
  });
  it("validates bounds, positive stop and exact prices", () => {
    expect(validateInitialStop(10000, 9500, 500, 500)).toBe(true);
    for (const price of [0, -1, 10000, 9500.5, 9499, 9501, NaN]) {
      expect(validateInitialStop(10000, price, 500, 500)).toBe(false);
    }
    expect(() => stop({ kind: "FIXED", distancePaise: 0 })).toThrow(RangeError);
    expect(() =>
      stop({ kind: "ATR", period: 0, multiplierBps: 10000 }),
    ).toThrow(RangeError);
    expect(() =>
      stop({ kind: "FIXED", distancePaise: 1 }, history, at, 2, 1),
    ).toThrow(RangeError);
    expect(
      stop({ kind: "FIXED", distancePaise: 10000 }, history, at, 10000, 10000),
    ).toEqual({ allowed: false, reason: "INVALID_STOP" });
  });
});
describe("trailing protection", () => {
  const last = candle(-1, 10000, 11200, 9900, 11000);
  const trail = (config: TrailConfig, previousStopPaise = 9500) =>
    tightenStop({
      contractId,
      asOfSec: at,
      entryPaise: 10000,
      previousStopPaise,
      highWaterPaise: 11200,
      latestClosePaise: 11000,
      history: [last],
      config,
    });
  it("fixed, ATR, step, break-even and profit lock candidates", () => {
    expect(trail({ method: { kind: "FIXED", distancePaise: 500 } })).toBe(
      10700,
    );
    expect(
      trail({ method: { kind: "ATR", period: 1, multiplierBps: 10000 } }),
    ).toBe(9900);
    expect(
      trail({ method: { kind: "ATR", period: 2, multiplierBps: 10000 } }),
    ).toBe(9500);
    expect(
      trail({
        method: {
          kind: "STEP",
          activationGainPaise: 500,
          stepPaise: 200,
          lockAtActivationPaise: 100,
        },
      }),
    ).toBe(10700);
    expect(
      trail({ breakEven: { triggerGainPaise: 700, offsetPaise: 20 } }),
    ).toBe(10020);
    expect(
      trail({
        profitLocks: [
          { triggerGainPaise: 700, lockGainPaise: 300 },
          { triggerGainPaise: 1200, lockGainPaise: 800 },
        ],
      }),
    ).toBe(10800);
  });
  it("never loosens, even when ATR expands or the latest close retraces", () => {
    expect(
      trail(
        { method: { kind: "ATR", period: 1, multiplierBps: 30000 } },
        10600,
      ),
    ).toBe(10600);
    expect(trail({ method: { kind: "FIXED", distancePaise: 1 } }, 10500)).toBe(
      10999,
    );
    expect(
      trail({ method: { kind: "FIXED", distancePaise: 10000 } }, 11000),
    ).toBe(11000);
  });
  it("respects activation and exact step boundaries", () => {
    expect(
      trail({
        activationGainPaise: 1201,
        method: { kind: "FIXED", distancePaise: 500 },
      }),
    ).toBe(9500);
    expect(
      trail({
        activationGainPaise: 1200,
        method: { kind: "FIXED", distancePaise: 500 },
      }),
    ).toBe(10700);
    for (const gain of [699, 700, 899, 900]) {
      const b = candle(-1, 10000, 10000 + gain, 9900, 10000 + gain);
      expect(
        tightenStop({
          contractId,
          asOfSec: at,
          entryPaise: 10000,
          previousStopPaise: 9500,
          highWaterPaise: b.highPaise,
          latestClosePaise: b.closePaise,
          history: [b],
          config: {
            method: {
              kind: "STEP",
              activationGainPaise: 700,
              stepPaise: 200,
              lockAtActivationPaise: 100,
            },
          },
        }),
      ).toBe(gain < 700 ? 9500 : gain < 900 ? 10100 : 10300);
    }
  });
  it("rejects invalid locking config and an unverified close", () => {
    expect(() =>
      trail({ method: { kind: "FIXED", distancePaise: 0 } }),
    ).toThrow(RangeError);
    expect(() =>
      trail({ profitLocks: [{ triggerGainPaise: 100, lockGainPaise: 100 }] }),
    ).toThrow(RangeError);
    expect(() =>
      tightenStop({
        contractId,
        asOfSec: at,
        entryPaise: 10000,
        previousStopPaise: 9500,
        highWaterPaise: 11200,
        latestClosePaise: 10999,
        history: [last],
        config: {},
      }),
    ).toThrow(RangeError);
  });
});
describe("premium CSV", () => {
  it("parses integer paise exactly and preserves identity", () => {
    expect(
      parsePremiumCsv(
        "time,open,high,low,close\n100,1.05,2,0.99,1.1",
        contractId,
        60,
      ),
    ).toEqual([
      {
        kind: "OPTION_PREMIUM",
        contractId,
        openSec: 100,
        durationSec: 60,
        openPaise: 105,
        highPaise: 200,
        lowPaise: 99,
        closePaise: 110,
      },
    ]);
  });
  it.each([
    "100,1.001,2,1,1",
    "100,1,0.5,1,1",
    "100,0,2,1,1",
    "100,1,2,1,1,9",
    "100,1,2,1,1\n100,1,2,1,1",
    "100,90071992547410,90071992547410,1,1",
  ])("rejects malformed rows %s", (row) => {
    expect(() =>
      parsePremiumCsv("time,open,high,low,close\n" + row, contractId, 60),
    ).toThrow(RangeError);
  });
});
