import { describe, expect, it } from "vitest";
import {
  chronologicalSplits,
  optimizeWalkForward,
  summarize,
  type WalkForwardInput,
  type CandidateEvaluator,
} from "../../src/shared/strategy-optimization";
import { baseCost, candidate, dataset, objective, row } from "./fixtures";
const splits = {
  warmupSessions: 1,
  trainSessions: 3,
  testSessions: 2,
  embargoSessions: 1,
  holdoutSessions: 2,
  expanding: false,
};
const input: WalkForwardInput = {
  dataset: dataset(12),
  candidates: [candidate, { ...candidate, id: "b" }],
  splits,
  objective,
  baseCost,
  stressCosts: [{ id: "stress", extraFeePaise: 20, extraSlipPaise: 10 }],
  maxEvaluations: 100,
};
describe("chronological splits", () => {
  it("separates warm up, training, embargo, independent tests and final holdout", () => {
    const s = chronologicalSplits(12, splits);
    expect(s.folds).toEqual([
      { train: [1, 2, 3], embargo: [4], test: [5, 6] },
      { train: [3, 4, 5], embargo: [6], test: [7, 8] },
    ]);
    expect(s.development).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(s.holdoutEmbargo).toEqual([9]);
    expect(s.holdout).toEqual([10, 11]);
  });
  it("expands training only", () =>
    expect(
      chronologicalSplits(12, { ...splits, expanding: true }).folds[1]?.train,
    ).toEqual([1, 2, 3, 4, 5]));
  it.each([
    { trainSessions: 0 },
    { embargoSessions: -1 },
    { holdoutSessions: 0 },
    { warmupSessions: 100 },
    { testSessions: 1.1 },
  ])("rejects invalid split %j", (patch) =>
    expect(() => chronologicalSplits(12, { ...splits, ...patch })).toThrow(),
  );
});
describe("selection without holdout leakage", () => {
  it("uses only training winner for tests and final holdout; passes no future session to evaluator", () => {
    const visited: string[] = [];
    const evaluate: CandidateEvaluator = (c, p, cost) => {
      const i = p.length - 1;
      expect(p.at(-1)?.openSec).toBe(input.dataset.sessions[i]?.openSec);
      visited.push(c.id + ":" + i + ":" + cost.id);
      return row(
        p.at(-1)!,
        (c.id === "a" ? (i >= 10 ? -500 : 100) : i >= 10 ? 99999 : 50) -
          cost.extraFeePaise,
      );
    };
    const result = optimizeWalkForward(input, evaluate);
    expect(result.folds.map((f) => f.test.candidateId)).toEqual(["a", "a"]);
    expect(result.holdout.candidateId).toBe("a");
    expect(result.holdout.metrics?.netPaise).toBe(-1000);
    expect(result.holdout.stress[0]?.metrics?.netPaise).toBe(-1040);
    expect(result.outOfSample.netPaise).toBe(400);
    expect(visited.some((v) => /^b:1[01]:/.test(v))).toBe(false);
    expect(visited.some((v) => /^[ab]:0:/.test(v))).toBe(false);
  });
  it("stable tie-break independent of candidate order", () => {
    const ev: CandidateEvaluator = (_, p) => row(p.at(-1)!, 10);
    expect(
      optimizeWalkForward(
        { ...input, candidates: [...input.candidates].reverse() },
        ev,
      ).holdout.candidateId,
    ).toBe("a");
  });
  it("does not optimize on stress scenario", () => {
    const ev: CandidateEvaluator = (c, p, cost) =>
      row(p.at(-1)!, c.id === "a" ? (cost.id === "base" ? 20 : -500) : 10);
    expect(optimizeWalkForward(input, ev).holdout.candidateId).toBe("a");
  });
  it("does not cherry-pick missing sessions or zero them out", () => {
    const ev: CandidateEvaluator = (c, p) =>
      row(p.at(-1)!, c.id === "a" ? (p.length === 3 ? null : 10000) : 20);
    expect(optimizeWalkForward(input, ev).holdout.candidateId).toBe("b");
  });
  it("no eligible training winner produces flat no-selection OOS and no holdout access", () => {
    let latest = 0;
    const ev: CandidateEvaluator = (_, p) => {
      latest = Math.max(latest, p.length);
      return row(p.at(-1)!, -100);
    };
    const r = optimizeWalkForward(input, ev);
    expect(r.holdout.candidateId).toBeNull();
    expect(r.outOfSample.netPaise).toBe(0);
    expect(latest).toBe(9);
  });
  it("unavailable chosen test remains unavailable", () => {
    const r = optimizeWalkForward(input, (_, p) =>
      row(p.at(-1)!, p.length === 11 ? null : 100),
    );
    expect(r.holdout.metrics?.netPaise).toBeNull();
  });
  it("bounds compute, duplicate identifiers and stress costs", () => {
    const ev: CandidateEvaluator = (_, p) => row(p.at(-1)!, 100);
    expect(() =>
      optimizeWalkForward({ ...input, maxEvaluations: 1 }, ev),
    ).toThrow();
    expect(() =>
      optimizeWalkForward({ ...input, candidates: [candidate, candidate] }, ev),
    ).toThrow();
    expect(() =>
      optimizeWalkForward({ ...input, stressCosts: [baseCost] }, ev),
    ).toThrow();
  });
  it("fails evaluator timestamp mismatch", () =>
    expect(() =>
      optimizeWalkForward(input, () => row(input.dataset.sessions[0]!, 100)),
    ).toThrow());
  it("reuses cached evaluation and is reproducible", () => {
    const ev: CandidateEvaluator = (_, p) => row(p.at(-1)!, 50);
    expect(optimizeWalkForward(input, ev)).toEqual(
      optimizeWalkForward(input, ev),
    );
  });
});
describe("objective", () => {
  it("applies integer drawdown penalty and includes flat sessions", () => {
    const [a, b, c] = input.dataset.sessions;
    const r = summarize([row(a!, 100), row(b!, -40), row(c!, 0)], objective);
    expect(r.netPaise).toBe(60);
    expect(r.scorePaise).toBe(20);
    expect(r.trades).toBe(2);
  });
  it("rejects missing or insufficient trade data", () => {
    const a = input.dataset.sessions[0]!;
    expect(summarize([row(a, null)], objective).reasons).toEqual([
      "INCOMPLETE_COVERAGE",
    ]);
    expect(summarize([row(a, 0)], objective).reasons).toEqual([
      "INSUFFICIENT_TRADES",
    ]);
  });
  it("rejects mismatched integer P&L", () =>
    expect(() =>
      summarize(
        [{ ...row(input.dataset.sessions[0]!, 3), netPaise: 2 }],
        objective,
      ),
    ).toThrow());
});
