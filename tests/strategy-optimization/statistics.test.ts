import { describe, expect, it } from "vitest";
import {
  blockBootstrap,
  tradeBootstrap,
  regimePerformance,
  parameterSensitivity,
  generalizationDiagnostics,
  summarize,
} from "../../src/shared/strategy-optimization";
import { candidate, objective, row, sessions } from "./fixtures";
const days = sessions(5);
const rows = days.map((d, i) => row(d, [100, -50, 0, 100, -50][i]!));
const config = {
  seed: 42,
  paths: 100,
  blockSessions: 2,
  horizonSessions: 5,
  startingCapitalPaise: 1000,
  ruinThresholdPaise: 0,
};
describe("conditional resampling", () => {
  it("reproducible moving-block draws including zero days", () => {
    const a = blockBootstrap(rows, config);
    expect(a).toEqual(blockBootstrap(rows, config));
    expect(a).not.toEqual(blockBootstrap(rows, { ...config, seed: 43 }));
    expect(a.netPaise.p025).toBeLessThanOrEqual(a.netPaise.p50);
    expect(a.netPaise.p50).toBeLessThanOrEqual(a.netPaise.p975);
  });
  it("known constant outcomes and first-passage ruin", () => {
    const positive = days.map((d) => row(d, 100)),
      negative = days.map((d) => row(d, -600));
    expect(blockBootstrap(positive, config).netPaise).toEqual({
      p025: 500,
      p50: 500,
      p975: 500,
    });
    expect(blockBootstrap(negative, config)).toMatchObject({
      ruinedPaths: 100,
      conditionalRuinFraction: 1,
      netPaise: { p025: -1200, p50: -1200, p975: -1200 },
    });
  });
  it("rejects missing data, invalid seeds and blocks", () => {
    expect(() =>
      blockBootstrap([row(days[0]!, null), ...rows.slice(1)], config),
    ).toThrow();
    expect(() =>
      blockBootstrap(rows, { ...config, blockSessions: 6 }),
    ).toThrow();
    expect(() => blockBootstrap(rows, { ...config, seed: -1 })).toThrow();
  });
  it("reuses IID risk bootstrap separately", () => {
    const c = {
      seed: 42,
      paths: 20,
      tradesPerPath: 4,
      startingCapitalPaise: 1000,
      ruinThresholdPaise: 0,
    };
    expect(tradeBootstrap(rows, c)).toEqual(tradeBootstrap(rows, c));
    expect(() => tradeBootstrap([row(days[0]!, null)], c)).toThrow();
  });
});
describe("diagnostics", () => {
  it("stratifies actual observed entry regime and rejects incomplete coverage", () => {
    expect(regimePerformance(rows, 1000)?.[0]).toMatchObject({
      regime: "SIDEWAYS",
      analytics: { tradeCount: 4, netPaise: 100 },
    });
    expect(regimePerformance([row(days[0]!, null)], 1000)).toBeNull();
  });
  it("compares only one-coordinate training trials", () => {
    const b = {
      ...candidate,
      id: "b",
      coordinates: { atr: 3 },
      settings: { ...candidate.settings, atr: 3 },
    };
    const c = { ...candidate, id: "c", coordinates: { atr: 3, other: 4 } };
    expect(
      parameterSensitivity(
        [candidate, b, c],
        [
          { candidateId: "a", metrics: summarize(rows, objective) },
          {
            candidateId: "b",
            metrics: summarize(
              days.map((d) => row(d, 100)),
              objective,
            ),
          },
        ],
        "a",
      ),
    ).toEqual([
      {
        candidateId: "b",
        parameter: "atr",
        value: 3,
        scorePaise: 500,
        deltaPaise: 450,
      },
    ]);
  });
  it("flags out-of-sample sign reversal, not a calibrated overfit probability", () => {
    const trained = summarize(
      days.map((d) => row(d, 100)),
      objective,
    );
    const unseen = summarize(
      days.map((d) => row(d, -50)),
      objective,
    );
    expect(generalizationDiagnostics(trained, unseen, 5000)).toMatchObject({
      status: "WARNING",
      deteriorationBps: 15000,
    });
    expect(generalizationDiagnostics(trained, null, 5000).status).toBe(
      "UNAVAILABLE",
    );
  });
});
