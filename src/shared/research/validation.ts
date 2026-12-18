import { z } from "zod";
import { indices } from "../indices";
import { defaultTradeConfig, standardRiskVariants } from "../risk";
import {
  optimizeWalkForward,
  parameterGrid,
  validateDataset,
  type OptimizationDataset,
} from "../strategy-optimization";
import type { Settings } from "./config";

const int = z.number().int().safe().positive();
const price = z.number().finite().positive();
const name = z.string().trim().min(1).max(250);
const source = z.object({
  instrumentId: z.enum(indices),
  reliableSpotVolume: z.literal(false),
  provenance: z.object({
    datasetId: name,
    source: name,
    licenseOrPermission: name,
    permittedForThisUse: z.literal(true),
    classification: z.enum(["HISTORICAL_PREMIUM", "SYNTHETIC_TEST"]),
  }),
  sessions: z
    .array(
      z.object({
        openSec: int,
        spot: z
          .array(
            z.object({
              time: int,
              open: price,
              high: price,
              low: price,
              close: price,
            }),
          )
          .max(375),
        mappings: z.array(
          z.object({
            confirmedSec: int,
            side: z.union([z.literal(1), z.literal(-1)]),
            knownSec: int,
            instrumentId: name,
            contractId: name,
            optionSide: z.enum(["CE", "PE"]),
            expirySec: int,
            unitsPerLot: int,
            candles: z
              .array(
                z.object({
                  kind: z.literal("OPTION_PREMIUM"),
                  contractId: name,
                  openSec: int,
                  durationSec: z.literal(60),
                  openPaise: int,
                  highPaise: int,
                  lowPaise: int,
                  closePaise: int,
                }),
              )
              .max(375),
          }),
        ),
      }),
    )
    .min(1)
    .max(500),
});
export const validationDefaults = {
  train: 10,
  test: 3,
  holdout: 5,
  embargo: 1,
  warmup: 2,
  minTrades: 5,
  capital: 100000,
  fees: 60,
  slip: 0.1,
  stop: 5,
  t1: 7,
  t2: 15,
};
export type ValidationOptions = typeof validationDefaults;
export function validateHistory(
  raw: unknown,
  now: number,
  settings: Settings,
  selected: string[],
  o: ValidationOptions,
) {
  const result = source.safeParse(raw);
  if (!result.success)
    throw Error(
      "Invalid premium dataset · " +
        result.error.issues[0]?.path.join(".") +
        " · " +
        result.error.issues[0]?.message,
    );
  const dataset: OptimizationDataset = result.data;
  validateDataset(dataset);
  if (dataset.sessions.at(-1)!.openSec + 22500 > now)
    throw Error("Only completed historical sessions are accepted");
  if (!selected.length || selected.length > 10)
    throw Error("Select 1–10 strategies");
  const paise = (v: number) => Math.round(100 * v);
  if (
    !Object.values(o).every((v) => Number.isFinite(v) && v >= 0 && v <= 1e9) ||
    paise(o.stop) < 100 ||
    paise(o.stop) > 2000 ||
    paise(o.t1) <= 0 ||
    paise(o.t2) <= paise(o.t1) ||
    paise(o.slip) >= paise(o.stop)
  )
    throw Error(
      "Check costs and targets. Fixed stop must be 1–20 points and exceed slippage.",
    );
  const risk = standardRiskVariants({
    ...defaultTradeConfig(1),
    lots: 1,
    target1Lots: 0,
    initialStopDistancePaise: paise(o.stop),
    target1DistancePaise: paise(o.t1),
    target2DistancePaise: paise(o.t2),
    roundTripFeesPaise: paise(o.fees),
    slipPerUnitPerFillPaise: paise(o.slip),
  });
  const candidates = selected.flatMap((strategy) =>
    risk
      .filter((v) => ["fixed", "atr", "swing"].includes(v.id))
      .flatMap((v) =>
        parameterGrid({
          strategy,
          base: settings,
          axes: [],
          risk: { ...v, distanceBasis: "FILL" },
          maxCandidates: 1,
        }),
      ),
  );
  const run = optimizeWalkForward({
    dataset,
    candidates,
    splits: {
      warmupSessions: o.warmup,
      trainSessions: o.train,
      testSessions: o.test,
      holdoutSessions: o.holdout,
      embargoSessions: o.embargo,
      expanding: false,
    },
    objective: {
      startingCapitalPaise: paise(o.capital),
      minTrades: o.minTrades,
      minNetPaise: 0,
      drawdownPenaltyBps: 10000,
    },
    baseCost: { id: "base", extraFeePaise: 0, extraSlipPaise: 0 },
    stressCosts: [
      {
        id: "stress",
        extraFeePaise: Math.max(1, paise(o.fees)),
        extraSlipPaise: Math.max(1, paise(o.slip)),
      },
    ],
    maxEvaluations: 30000,
  });
  const label = (id: string | null) => {
    const c = candidates.find((x) => x.id === id);
    return c ? c.strategy + " · " + c.risk.id : "No eligible candidate";
  };
  const tested = run.folds.filter((f) => f.test.candidateId !== null).length;
  return {
    scope: {
      mode: "INDEPENDENT_STRATEGY_PREMIUM_RESEARCH" as const,
      marketSelectionApplied: false as const,
      managedPortfolioLimitsApplied: false as const,
    },
    source: dataset.provenance,
    instrument: run.instrumentId,
    folds: run.folds.length,
    tested,
    oos: tested ? run.outOfSample : null,
    holdout: run.holdout.metrics,
    stress: run.holdout.stress[0]?.metrics,
    winner: label(run.holdout.candidateId),
    training: run.training.map((t) => ({
      label: label(t.candidateId),
      metrics: t.metrics,
    })),
    issues: [
      ...new Set(
        [...run.outOfSampleRows, ...run.holdout.rows].flatMap((r) => r.reasons),
      ),
    ],
  };
}
export type ValidationResult = ReturnType<typeof validateHistory>;
