import type { Candle } from "../chart-strategies";
import type { Settings } from "../research/config";
import type { MarketRegime } from "../market-intelligence";
import type { PremiumCandle, ResearchDataset, ResearchVariant } from "../risk";

export type PremiumMapping = Readonly<{
  confirmedSec: number;
  side: 1 | -1;
  knownSec: number;
  instrumentId: string;
  contractId: string;
  optionSide: "CE" | "PE";
  expirySec: number;
  unitsPerLot: number;
  candles: readonly PremiumCandle[];
}>;
/** Calendar is explicitly supplied, including missing expected sessions. */
export type ResearchSession = Readonly<{
  openSec: number;
  spot: readonly Candle[];
  mappings: readonly PremiumMapping[];
}>;
export type OptimizationDataset = Readonly<{
  provenance: ResearchDataset;
  instrumentId: string;
  reliableSpotVolume: boolean;
  sessions: readonly ResearchSession[];
}>;
export type ParameterValue = number | boolean | string;
export type Candidate = Readonly<{
  id: string;
  strategy: string;
  settings: Settings;
  risk: ResearchVariant;
  coordinates: Readonly<Record<string, ParameterValue>>;
}>;
export type CostScenario = Readonly<{
  id: string;
  extraFeePaise: number;
  extraSlipPaise: number;
}>;
export type ClosedSample = Readonly<{
  signalSec: number;
  closedObservedSec: number;
  contractId: string;
  regime: MarketRegime;
  netPaise: number;
  ambiguousBars: number;
}>;
export type SessionResult = Readonly<{
  openSec: number;
  status: "COMPLETE" | "UNAVAILABLE";
  reasons: readonly string[];
  signals: number;
  skippedOverlap: number;
  trades: readonly ClosedSample[];
  netPaise: number | null;
}>;
export type CandidateEvaluator = (
  candidate: Candidate,
  // Only sessions through the evaluation session may be passed.
  prefix: readonly ResearchSession[],
  cost: CostScenario,
) => SessionResult;
