import { riskAnalytics } from "../risk";
import { parameters } from "../research/config";
import { modules } from "../research/engine";
import { integer, nonnegative, positive, safe, sum } from "../risk/money";
import type {
  Candidate,
  CandidateEvaluator,
  CostScenario,
  OptimizationDataset,
  SessionResult,
} from "./types";
import {
  evaluatePremiumSession,
  validateCost,
  validateDataset,
} from "./premium-replay";

export type SplitConfig = Readonly<{
  warmupSessions: number;
  trainSessions: number;
  testSessions: number;
  embargoSessions: number;
  holdoutSessions: number;
  expanding: boolean;
}>;
export type Fold = Readonly<{
  train: readonly number[];
  test: readonly number[];
  embargo: readonly number[];
}>;
const seq = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => from + i);
export function chronologicalSplits(sessionCount: number, c: SplitConfig) {
  positive(sessionCount, "session count");
  nonnegative(c.warmupSessions, "warmup");
  positive(c.trainSessions, "train");
  positive(c.testSessions, "test");
  nonnegative(c.embargoSessions, "embargo");
  positive(c.holdoutSessions, "holdout");
  if (typeof c.expanding !== "boolean" || sessionCount > 10000)
    throw new RangeError("split config");
  const holdoutStart = sessionCount - c.holdoutSessions;
  const developmentEnd = holdoutStart - c.embargoSessions;
  const folds: Fold[] = [];
  for (
    let end = c.warmupSessions + c.trainSessions;
    end + c.embargoSessions + c.testSessions <= developmentEnd;
    end += c.testSessions
  ) {
    folds.push({
      train: seq(c.expanding ? c.warmupSessions : end - c.trainSessions, end),
      embargo: seq(end, end + c.embargoSessions),
      test: seq(
        end + c.embargoSessions,
        end + c.embargoSessions + c.testSessions,
      ),
    });
  }
  if (!folds.length)
    throw new RangeError(
      "insufficient sessions for walk-forward and untouched holdout",
    );
  return {
    folds,
    development: seq(c.warmupSessions, developmentEnd),
    holdoutEmbargo: seq(developmentEnd, holdoutStart),
    holdout: seq(holdoutStart, sessionCount),
  };
}
export type Objective = Readonly<{
  startingCapitalPaise: number;
  minTrades: number;
  minNetPaise: number;
  drawdownPenaltyBps: number;
}>;
export type Evaluation = Readonly<{
  sessions: number;
  completeSessions: number;
  unavailableSessions: number;
  trades: number;
  netPaise: number | null;
  scorePaise: number | null;
  eligible: boolean;
  reasons: readonly string[];
  analytics: ReturnType<typeof riskAnalytics> | null;
  dailyAnalytics: ReturnType<typeof riskAnalytics> | null;
}>;
export function validateObjective(o: Objective) {
  positive(o.startingCapitalPaise, "capital");
  positive(o.minTrades, "minimum trades");
  integer(o.minNetPaise, "minimum net");
  nonnegative(o.drawdownPenaltyBps, "drawdown penalty");
}
export function summarize(
  rows: readonly SessionResult[],
  o: Objective,
): Evaluation {
  validateObjective(o);
  let prior = 0;
  for (const r of rows) {
    if (
      !Number.isSafeInteger(r.openSec) ||
      r.openSec <= prior ||
      !["COMPLETE", "UNAVAILABLE"].includes(r.status)
    )
      throw new RangeError("invalid or unordered session results");
    nonnegative(r.signals, "signals");
    nonnegative(r.skippedOverlap, "skipped overlap");
    if (r.trades.length + r.skippedOverlap > r.signals)
      throw new RangeError("trade counts");
    let last = r.openSec;
    for (const t of r.trades) {
      positive(t.signalSec, "signal time");
      positive(t.closedObservedSec, "observed exit");
      if (
        t.signalSec < last ||
        t.closedObservedSec <= t.signalSec ||
        t.closedObservedSec > r.openSec + 22500
      )
        throw new RangeError("overlapping or out-of-session trades");
      nonnegative(t.ambiguousBars, "ambiguous bars");
      last = t.closedObservedSec;
    }
    prior = r.openSec;
    if (
      r.status === "COMPLETE" &&
      (r.netPaise === null ||
        sum(r.trades.map((t) => t.netPaise)) !== r.netPaise)
    )
      throw new RangeError("session P&L mismatch");
    if (r.status === "UNAVAILABLE" && (r.netPaise !== null || r.trades.length))
      throw new RangeError("unavailable P&L");
  }
  const complete = rows.filter((r) => r.status === "COMPLETE");
  const count = complete.reduce((a, r) => a + r.trades.length, 0);
  const base = {
    sessions: rows.length,
    completeSessions: complete.length,
    unavailableSessions: rows.length - complete.length,
    trades: count,
  };
  if (!rows.length || rows.length !== complete.length)
    return {
      ...base,
      netPaise: null,
      scorePaise: null,
      eligible: false,
      reasons: ["INCOMPLETE_COVERAGE"],
      analytics: null,
      dailyAnalytics: null,
    };
  const daily = complete.map((r) => r.netPaise!);
  const analytics = riskAnalytics(
    complete.flatMap((r) => r.trades.map((t) => t.netPaise)),
    o.startingCapitalPaise,
  );
  const dailyAnalytics = riskAnalytics(daily, o.startingCapitalPaise);
  const netPaise = sum(daily);
  const scorePaise = safe(
    BigInt(netPaise) -
      (BigInt(analytics.maxDrawdownPaise) * BigInt(o.drawdownPenaltyBps)) /
        10000n,
  );
  const reasons: string[] = [];
  if (count < o.minTrades) reasons.push("INSUFFICIENT_TRADES");
  if (netPaise < o.minNetPaise) reasons.push("BELOW_MIN_NET");
  return {
    ...base,
    netPaise,
    scorePaise,
    eligible: !reasons.length,
    reasons,
    analytics,
    dailyAnalytics,
  };
}
type Ranked = Readonly<{
  candidateId: string;
  strategy: string;
  metrics: Evaluation;
}>;
const rank = (a: Ranked, b: Ranked) => {
  const x = a.metrics,
    y = b.metrics;
  return (
    Number(y.eligible) - Number(x.eligible) ||
    ((y.scorePaise ?? -Infinity) > (x.scorePaise ?? -Infinity)
      ? 1
      : (y.scorePaise ?? -Infinity) < (x.scorePaise ?? -Infinity)
        ? -1
        : 0) ||
    (a.candidateId < b.candidateId ? -1 : a.candidateId > b.candidateId ? 1 : 0)
  );
};
export type WalkForwardInput = Readonly<{
  dataset: OptimizationDataset;
  candidates: readonly Candidate[];
  splits: SplitConfig;
  objective: Objective;
  baseCost: CostScenario;
  stressCosts: readonly CostScenario[];
  maxEvaluations: number;
}>;
export function optimizeWalkForward(
  input: WalkForwardInput,
  evaluator?: CandidateEvaluator,
) {
  const { dataset, candidates, objective, baseCost, stressCosts } = input;
  validateDataset(dataset);
  validateObjective(objective);
  validateCost(baseCost);
  const ids = new Set<string>();
  const costIds = new Set([baseCost.id]);
  for (const c of stressCosts) {
    validateCost(c);
    if (
      costIds.has(c.id) ||
      c.extraFeePaise < baseCost.extraFeePaise ||
      c.extraSlipPaise < baseCost.extraSlipPaise
    )
      throw new RangeError("duplicate or non-stress cost");
    costIds.add(c.id);
  }
  if (!candidates.length) throw new RangeError("no candidates");
  for (const c of candidates) {
    if (!c.id.trim() || ids.has(c.id))
      throw new RangeError("duplicate candidate ID");
    parameters.parse(c.settings);
    if (!modules.some((m) => m.name === c.strategy))
      throw new RangeError("unknown strategy");
    ids.add(c.id);
  }
  const split = chronologicalSplits(dataset.sessions.length, input.splits);
  positive(input.maxEvaluations, "evaluation cap");
  if (
    input.maxEvaluations > 100000 ||
    BigInt(candidates.length) *
      BigInt(dataset.sessions.length) *
      BigInt(costIds.size) >
      BigInt(input.maxEvaluations)
  )
    throw new RangeError("evaluation work cap");
  const replay: CandidateEvaluator =
    evaluator ??
    ((candidate, prefix, cost) =>
      evaluatePremiumSession(
        dataset,
        prefix,
        candidate,
        cost,
        objective.startingCapitalPaise,
      ));
  const cache = new Map<string, SessionResult>();
  const get = (candidate: Candidate, i: number, cost: CostScenario) => {
    const key = JSON.stringify([candidate.id, i, cost.id]);
    const cached = cache.get(key);
    if (cached) return cached;
    const r = replay(candidate, dataset.sessions.slice(0, i + 1), cost);
    if (r.openSec !== dataset.sessions[i]!.openSec)
      throw new RangeError("evaluator returned wrong session");
    // Validate basic accounting before caching. Custom evaluators are trusted
    // to honor prefix and causal execution contracts.
    summarize([r], objective);
    cache.set(key, r);
    return r;
  };
  const ranked = (indices: readonly number[]) =>
    candidates
      .map((candidate) => ({
        candidateId: candidate.id,
        strategy: candidate.strategy,
        metrics: summarize(
          indices.map((i) => get(candidate, i, baseCost)),
          objective,
        ),
      }))
      .sort(rank);
  const trials = (
    winner: Candidate | undefined,
    indices: readonly number[],
  ) => {
    if (!winner)
      return {
        candidateId: null,
        rows: [] as SessionResult[],
        metrics: null,
        stress: [],
      };
    const rows = indices.map((i) => get(winner, i, baseCost));
    return {
      candidateId: winner.id,
      rows,
      metrics: summarize(rows, objective),
      stress: stressCosts.map((cost) => ({
        cost,
        metrics: summarize(
          indices.map((i) => get(winner, i, cost)),
          objective,
        ),
      })),
    };
  };
  const winner = (r: readonly Ranked[]) =>
    candidates.find(
      (c) => c.id === r.find((v) => v.metrics.eligible)?.candidateId,
    );
  const folds = split.folds.map((fold) => {
    const training = ranked(fold.train);
    return { fold, training, test: trials(winner(training), fold.test) };
  });
  // Final fit on development ONLY. No other holdout candidate is evaluated.
  const training = ranked(split.development);
  const selected = winner(training);
  const holdout = trials(selected, split.holdout);
  // No selection is explicitly flat; unavailable selected rows remain unavailable.
  const outOfSampleRows = folds.flatMap((f) =>
    f.test.candidateId
      ? f.test.rows
      : f.fold.test.map((i) => ({
          openSec: dataset.sessions[i]!.openSec,
          status: "COMPLETE" as const,
          reasons: ["NO_TRAINING_WINNER"],
          trades: [],
          signals: 0,
          skippedOverlap: 0,
          netPaise: 0,
        })),
  );
  return {
    dataset: dataset.provenance,
    instrumentId: dataset.instrumentId,
    split,
    folds,
    training,
    holdout,
    outOfSampleRows,
    outOfSample: summarize(outOfSampleRows, objective),
    evaluations: cache.size,
  };
}
