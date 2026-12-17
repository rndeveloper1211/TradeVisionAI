import { defaults } from "../../src/shared/research/config";
import { modules } from "../../src/shared/research/engine";
import { defaultResearchVariants } from "../../src/shared/risk";
import type {
  Candidate,
  OptimizationDataset,
  ResearchSession,
  SessionResult,
  CostScenario,
} from "../../src/shared/strategy-optimization";

export const open = Date.parse("2025-01-02T09:15:00+05:30") / 1000;
export const baseCost: CostScenario = {
  id: "base",
  extraFeePaise: 0,
  extraSlipPaise: 0,
};
export const candidate: Candidate = {
  id: "a",
  strategy: modules[0]!.name,
  settings: {
    ...defaults,
    primary: 1,
    confirmation: 1,
    higher: 5,
    openingMinutes: 3,
    atr: 2,
    directOrb: true,
    end: "09:20",
  },
  risk: defaultResearchVariants()[0]!,
  coordinates: { atr: 2 },
};
export const objective = {
  startingCapitalPaise: 100000,
  minTrades: 1,
  minNetPaise: 0,
  drawdownPenaltyBps: 10000,
};
export function sessions(n: number): ResearchSession[] {
  const result: ResearchSession[] = [];
  let day = open;
  while (result.length < n) {
    if (![0, 6].includes(new Date(day * 1000).getUTCDay()))
      result.push({ openSec: day, spot: [], mappings: [] });
    day += 86400;
  }
  return result;
}
export function dataset(n: number): OptimizationDataset {
  return {
    instrumentId: "TEST_INDEX",
    reliableSpotVolume: false,
    provenance: {
      datasetId: "fixture",
      source: "synthetic unit test",
      licenseOrPermission: "test only",
      permittedForThisUse: true,
      classification: "SYNTHETIC_TEST",
    },
    sessions: sessions(n),
  };
}
export function row(
  session: ResearchSession,
  net: number | null,
): SessionResult {
  if (net === null)
    return {
      openSec: session.openSec,
      status: "UNAVAILABLE",
      reasons: ["MISSING"],
      signals: 1,
      skippedOverlap: 0,
      trades: [],
      netPaise: null,
    };
  return {
    openSec: session.openSec,
    status: "COMPLETE",
    reasons: [],
    signals: net === 0 ? 0 : 1,
    skippedOverlap: 0,
    netPaise: net,
    trades:
      net === 0
        ? []
        : [
            {
              signalSec: session.openSec + 60,
              closedObservedSec: session.openSec + 120,
              contractId: "fixture",
              regime: "SIDEWAYS",
              netPaise: net,
              ambiguousBars: 0,
            },
          ],
  };
}
export const realFixture = (): OptimizationDataset => {
  const d = dataset(1);
  const spot = Array.from({ length: 375 }, (_, i) => ({
    time: open + 60 * i,
    open: 100,
    high: i === 3 ? 103 : 101,
    low: 99,
    close: i === 3 ? 102 : 100,
  }));
  const confirmedSec = open + 240;
  const candles = Array.from({ length: 8 }, (_, i) => ({
    kind: "OPTION_PREMIUM" as const,
    contractId: "TEST_CE",
    openSec: open + i * 60,
    durationSec: 60,
    openPaise: 10000,
    highPaise: i === 4 ? 11600 : 10100,
    lowPaise: 9900,
    closePaise: 10000,
  }));
  return {
    ...d,
    sessions: [
      {
        openSec: open,
        spot,
        mappings: [
          {
            confirmedSec,
            side: 1,
            knownSec: confirmedSec,
            instrumentId: d.instrumentId,
            contractId: "TEST_CE",
            optionSide: "CE",
            expirySec: open + 22500,
            unitsPerLot: 10,
            candles,
          },
        ],
      },
    ],
  };
};
