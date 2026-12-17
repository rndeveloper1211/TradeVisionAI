import { describe, expect, it } from "vitest";
import {
  evaluatePremiumSession,
  parameterGrid,
  validateDataset,
} from "../../src/shared/strategy-optimization";
import { modules } from "../../src/shared/research/engine";
import { baseCost, candidate, objective, realFixture, open } from "./fixtures";
const run = (d = realFixture(), c = candidate, cost = baseCost) =>
  evaluatePremiumSession(
    d,
    d.sessions,
    c,
    cost,
    objective.startingCapitalPaise,
  );
describe("actual strategy-to-option replay", () => {
  it("uses confirmed spot ORB and next premium open, two lots and actual cost", () => {
    const result = run();
    expect(result.status).toBe("COMPLETE");
    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]).toMatchObject({
      signalSec: open + 240,
      contractId: "TEST_CE",
      netPaise: 30000,
      closedObservedSec: open + 300,
    });
    expect(
      run(realFixture(), candidate, {
        id: "stress",
        extraFeePaise: 100,
        extraSlipPaise: 5,
      }).netPaise,
    ).toBe(29700);
  });
  it("blocks missing and future mapping", () => {
    const d = realFixture(),
      s = d.sessions[0]!,
      m = s.mappings[0]!;
    expect(run({ ...d, sessions: [{ ...s, mappings: [] }] }).reasons).toEqual([
      "MISSING_PREMIUM_MAPPING",
    ]);
    expect(
      run({
        ...d,
        sessions: [
          { ...s, mappings: [{ ...m, knownSec: m.confirmedSec + 1 }] },
        ],
      }).reasons,
    ).toEqual(["INVALID_OR_FUTURE_PREMIUM_MAPPING"]);
  });
  it.each([
    { optionSide: "PE" as const },
    { instrumentId: "WRONG" },
    { expirySec: open },
    { unitsPerLot: 0 },
  ])("rejects incompatible mapping %j", (patch) => {
    const d = realFixture(),
      s = d.sessions[0]!;
    expect(
      run({
        ...d,
        sessions: [{ ...s, mappings: [{ ...s.mappings[0]!, ...patch }] }],
      }).status,
    ).toBe("UNAVAILABLE");
  });
  it("rejects missing spot or premium data rather than imputing outcomes", () => {
    const d = realFixture(),
      s = d.sessions[0]!,
      m = s.mappings[0]!;
    expect(
      run({ ...d, sessions: [{ ...s, spot: s.spot.slice(0, -1) }] }).reasons,
    ).toEqual(["INCOMPLETE_SPOT_SESSION"]);
    expect(
      run({
        ...d,
        sessions: [
          {
            ...s,
            mappings: [
              {
                ...m,
                candles: m.candles.filter((b) => b.openSec !== m.confirmedSec),
              },
            ],
          },
        ],
      }).reasons,
    ).toEqual(["PREMIUM_MISSING_ENTRY"]);
  });
  it("rejects wrong premium identity and duplicate mapping", () => {
    const d = realFixture(),
      s = d.sessions[0]!,
      m = s.mappings[0]!;
    expect(
      run({ ...d, sessions: [{ ...s, mappings: [m, m] }] }).reasons,
    ).toEqual(["DUPLICATE_PREMIUM_MAPPING"]);
    expect(
      run({
        ...d,
        sessions: [
          {
            ...s,
            mappings: [
              {
                ...m,
                candles: m.candles.map((b) => ({ ...b, contractId: "OTHER" })),
              },
            ],
          },
        ],
      }).reasons,
    ).toEqual(["INVALID_PREMIUM_DATA"]);
  });
  it("does not allow permission bypass or volume fabrication", () => {
    const d = realFixture();
    expect(() =>
      validateDataset({
        ...d,
        provenance: { ...d.provenance, permittedForThisUse: false },
      }),
    ).toThrow();
    expect(
      run(d, { ...candidate, strategy: "VWAP Mean Reversion" }).reasons,
    ).toEqual(["UNRELIABLE_SPOT_VOLUME"]);
  });
  it("handles true no-signal day as flat", () => {
    const d = realFixture(),
      s = d.sessions[0]!;
    const result = run({
      ...d,
      sessions: [
        {
          ...s,
          spot: s.spot.map((b) => ({ ...b, close: 100, high: 101 })),
          mappings: [],
        },
      ],
    });
    expect(result).toMatchObject({
      status: "COMPLETE",
      netPaise: 0,
      signals: 0,
    });
  });
});
describe("strict strategy parameter grid", () => {
  it("supports all ten existing strategies", () => {
    for (const m of modules)
      expect(
        parameterGrid({
          strategy: m.name,
          base: candidate.settings,
          axes: [
            { key: "atr", values: [2, 3] },
            { key: "targetR", values: [2, 3] },
          ],
          risk: candidate.risk,
          maxCandidates: 4,
        }),
      ).toHaveLength(4);
  });
  it("grid stable regardless of axis order", () => {
    const axes = [
      { key: "atr" as const, values: [2, 3] },
      { key: "targetR" as const, values: [2, 3] },
    ];
    const g = {
      strategy: candidate.strategy,
      base: candidate.settings,
      risk: candidate.risk,
      maxCandidates: 4,
    };
    expect(parameterGrid({ ...g, axes })).toEqual(
      parameterGrid({ ...g, axes: [...axes].reverse() }),
    );
  });
  it("rejects invalid combinations, duplicated values, costs and too-large grids", () => {
    const g = {
      strategy: candidate.strategy,
      base: candidate.settings,
      risk: candidate.risk,
      maxCandidates: 2,
    };
    expect(() =>
      parameterGrid({ ...g, axes: [{ key: "atr", values: [2, 3, 4] }] }),
    ).toThrow();
    expect(() =>
      parameterGrid({ ...g, axes: [{ key: "atr", values: [2, 2] }] }),
    ).toThrow();
    expect(() =>
      parameterGrid({ ...g, axes: [{ key: "targetR", values: [0] }] }),
    ).toThrow();
    expect(() =>
      parameterGrid({ ...g, axes: [{ key: "costPoints", values: [0] }] }),
    ).toThrow();
  });
});

describe("warm-up and data integrity", () => {
  it("withholds days that never become indicator-ready in the eligible window", () => {
    expect(
      run(realFixture(), {
        ...candidate,
        settings: { ...candidate.settings, atr: 500 },
      }).reasons,
    ).toEqual(["INSUFFICIENT_INDICATOR_WARMUP"]);
  });
  it("requires earlier full session for PDH/PDL", () => {
    expect(
      run(realFixture(), {
        ...candidate,
        strategy: "PDH/PDL Breakout + Retest",
      }).reasons,
    ).toEqual(["MISSING_COMPLETE_PRIOR_SESSION"]);
  });
  it("incomplete premium after entry is not a zero or profitable outcome", () => {
    const d = realFixture(),
      s = d.sessions[0]!,
      m = s.mappings[0]!;
    const changed = {
      ...m,
      candles: m.candles.map((b) => ({ ...b, highPaise: 10100 })),
    };
    expect(
      run({ ...d, sessions: [{ ...s, mappings: [changed] }] }).reasons,
    ).toEqual(["PREMIUM_INCOMPLETE"]);
  });
});
