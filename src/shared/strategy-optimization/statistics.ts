import { riskAnalytics, monteCarloRisk } from "../risk";
import { parameters, type Settings } from "../research/config";
import { integer, nonnegative, positive, safe, sum } from "../risk/money";
import type { Candidate, SessionResult } from "./types";
import type { Evaluation } from "./walk-forward";

export function regimePerformance(
  rows: readonly SessionResult[],
  capitalPaise: number,
) {
  positive(capitalPaise, "capital");
  if (rows.some((r) => r.status !== "COMPLETE")) return null;
  const groups = new Map<string, number[]>();
  for (const r of rows)
    for (const t of r.trades) {
      const group = groups.get(t.regime) ?? [];
      group.push(t.netPaise);
      groups.set(t.regime, group);
    }
  return [...groups]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([regime, net]) => ({
      regime,
      analytics: riskAnalytics(net, capitalPaise),
    }));
}
/** Only exact one-coordinate neighbors within same strategy and risk variant.
 * Sensitivity uses training results, never the holdout. */
export function parameterSensitivity(
  candidates: readonly Candidate[],
  results: readonly { candidateId: string; metrics: Evaluation }[],
  centerId: string,
) {
  const center = candidates.find((c) => c.id === centerId);
  const score = results.find((r) => r.candidateId === centerId)?.metrics
    .scorePaise;
  if (!center || score == null) return [];
  const keys = Object.keys(center.coordinates).sort();
  const centerSettings = parameters.parse(center.settings);
  const settingsKeys = Object.keys(centerSettings) as (keyof Settings)[];
  const canonical = (value: unknown): string => {
    if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
    if (value !== null && typeof value === "object") {
      const record = value as Record<string, unknown>;
      return (
        "{" +
        Object.keys(record)
          .filter((k) => record[k] !== undefined)
          .sort()
          .map((k) => JSON.stringify(k) + ":" + canonical(record[k]))
          .join(",") +
        "}"
      );
    }
    return JSON.stringify(value) ?? "undefined";
  };
  const riskSignature = canonical(center.risk);
  // Coordinates are descriptive, not proof of comparable settings.
  if (
    keys.some(
      (k) =>
        !Object.hasOwn(centerSettings, k) ||
        center.coordinates[k] !== centerSettings[k as keyof Settings],
    )
  )
    return [];
  return candidates
    .flatMap((c) => {
      if (
        c.id === centerId ||
        c.strategy !== center.strategy ||
        c.risk.id !== center.risk.id ||
        Object.keys(c.coordinates).length !== keys.length ||
        keys.some((k) => !Object.hasOwn(c.coordinates, k))
      )
        return [];
      const changed = keys.filter(
        (k) => c.coordinates[k] !== center.coordinates[k],
      );
      if (changed.length !== 1 || canonical(c.risk) !== riskSignature)
        return [];
      const parsed = parameters.parse(c.settings);
      if (
        keys.some(
          (k) =>
            !Object.hasOwn(parsed, k) ||
            c.coordinates[k] !== parsed[k as keyof Settings],
        )
      )
        return [];
      const actual = settingsKeys.filter(
        (k) => parsed[k] !== centerSettings[k],
      );
      if (actual.length !== 1 || actual[0] !== changed[0]) return [];
      const other = results.find((r) => r.candidateId === c.id)?.metrics
        .scorePaise;
      return [
        {
          candidateId: c.id,
          parameter: changed[0]!,
          value: c.coordinates[changed[0]!]!,
          scorePaise: other ?? null,
          deltaPaise:
            other == null ? null : safe(BigInt(other) - BigInt(score)),
        },
      ];
    })
    .sort((a, b) =>
      a.candidateId < b.candidateId
        ? -1
        : a.candidateId > b.candidateId
          ? 1
          : 0,
    );
}
export type BootstrapConfig = Readonly<{
  seed: number;
  paths: number;
  blockSessions: number;
  horizonSessions: number;
  startingCapitalPaise: number;
  ruinThresholdPaise: number;
}>;
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const quantile = (x: readonly number[], p: number) =>
  x[Math.max(0, Math.ceil(x.length * p) - 1)]!;
/** Moving block bootstrap of complete session totals, including flat days.
 * No claim of forecast/calibrated probability; ruin measured at session closes. */
export function blockBootstrap(
  rows: readonly SessionResult[],
  c: BootstrapConfig,
) {
  nonnegative(c.seed, "seed");
  positive(c.paths, "paths");
  positive(c.blockSessions, "block");
  positive(c.horizonSessions, "horizon");
  positive(c.startingCapitalPaise, "capital");
  nonnegative(c.ruinThresholdPaise, "ruin");
  if (
    c.seed > 0xffffffff ||
    c.paths > 100000 ||
    BigInt(c.paths) * BigInt(c.horizonSessions) > 10000000n ||
    c.ruinThresholdPaise >= c.startingCapitalPaise ||
    c.blockSessions > rows.length ||
    rows.length < 2
  )
    throw new RangeError("bootstrap settings");
  let prior = 0;
  for (const r of rows) {
    if (
      r.openSec <= prior ||
      r.status !== "COMPLETE" ||
      r.netPaise === null ||
      sum(r.trades.map((t) => t.netPaise)) !== r.netPaise
    )
      throw new RangeError("bootstrap requires chronological complete P&L");
    prior = r.openSec;
  }
  const values = rows.map((r) => integer(r.netPaise!, "session net"));
  const random = rng(c.seed),
    totals: number[] = [],
    drawdowns: number[] = [];
  let ruin = 0;
  for (let p = 0; p < c.paths; p++) {
    let equity = BigInt(c.startingCapitalPaise),
      peak = equity,
      dd = 0n,
      failed = false;
    let sampled = 0;
    while (sampled < c.horizonSessions) {
      const start = Math.floor(
        random() * (values.length - c.blockSessions + 1),
      );
      for (
        let j = 0;
        j < c.blockSessions && sampled < c.horizonSessions;
        j++, sampled++
      ) {
        if (failed) continue;
        equity += BigInt(values[start + j]!);
        safe(equity);
        if (equity > peak) peak = equity;
        if (peak - equity > dd) dd = peak - equity;
        if (equity <= BigInt(c.ruinThresholdPaise)) {
          ruin++;
          failed = true;
        }
      }
    }
    totals.push(safe(equity - BigInt(c.startingCapitalPaise)));
    drawdowns.push(safe(dd));
  }
  totals.sort((a, b) => a - b);
  drawdowns.sort((a, b) => a - b);
  return {
    seed: c.seed,
    paths: c.paths,
    blockSessions: c.blockSessions,
    horizonSessions: c.horizonSessions,
    ruinedPaths: ruin,
    conditionalRuinFraction: ruin / c.paths,
    netPaise: {
      p025: quantile(totals, 0.025),
      p50: quantile(totals, 0.5),
      p975: quantile(totals, 0.975),
    },
    maxDrawdownPaise: {
      p50: quantile(drawdowns, 0.5),
      p95: quantile(drawdowns, 0.95),
    },
  };
}
/** Existing IID closed-trade bootstrap, reported separately from session blocks. */
export function tradeBootstrap(
  rows: readonly SessionResult[],
  config: Parameters<typeof monteCarloRisk>[1],
) {
  if (rows.some((r) => r.status !== "COMPLETE"))
    throw new RangeError("incomplete sample");
  return monteCarloRisk(
    rows.flatMap((r) => r.trades.map((t) => t.netPaise)),
    config,
  );
}

/** Descriptive generalization warning, not a hypothesis test or a calibrated
 * overfitting probability. Compare per-session rates because windows differ. */
export function generalizationDiagnostics(
  training: Evaluation,
  unseen: Evaluation | null,
  deteriorationThresholdBps: number,
) {
  nonnegative(deteriorationThresholdBps, "deterioration threshold");
  if (
    training.netPaise === null ||
    !training.sessions ||
    !unseen ||
    unseen.netPaise === null ||
    !unseen.sessions
  )
    return {
      status: "UNAVAILABLE" as const,
      trainPerSessionPaise: null,
      testPerSessionPaise: null,
      deteriorationBps: null,
      reasons: ["INCOMPLETE_OR_UNSELECTED"],
    };
  const train = training.netPaise / training.sessions,
    test = unseen.netPaise / unseen.sessions;
  const deterioration = train > 0 ? ((train - test) / train) * 10000 : null;
  const reasons: string[] = [];
  if (train > 0 && test <= 0) reasons.push("POSITIVE_TRAIN_NONPOSITIVE_TEST");
  if (deterioration !== null && deterioration >= deteriorationThresholdBps)
    reasons.push("OUT_OF_SAMPLE_DETERIORATION");
  if (!unseen.eligible) reasons.push(...unseen.reasons);
  return {
    status: reasons.length ? ("WARNING" as const) : ("NO_WARNING" as const),
    trainPerSessionPaise: train,
    testPerSessionPaise: test,
    deteriorationBps: deterioration,
    reasons,
  };
}
