import type { Index } from "../indices";
import type { Leg } from "../chain";
import type { Outcome } from "./toolbar-backtest";
import type { AutoFibResult } from "./auto-fib";
import type { OrbWeek } from "./orb-weekly";
import type {
  OrbProRangeInfo,
  OrbProSignal,
  OrbProSkippedSetup,
  OrbProSummary,
} from "./orb-pro";

export type FlashPick = {
  id: string;
  strategy: string;
  side: 1 | -1;
  confirmed: number;
  entry: number;
  stop: number;
  target: number;
  outcome: Outcome;
  exit?: number;
  exitBar?: number;
  points?: number;
  sma9?: number;
  ema9?: number;
  ema15?: number;
};
export type FlashMarket = {
  expiry: string;
  received: number;
  strike: number;
  spot: number;
  pcr?: number;
  call?: Leg;
  put?: Leg;
  callPeak?: number;
  putPeak?: number;
};
export type OrbAutoBacktest = {
  index: Index;
  resolution: number;
  source: "chart" | "rest";
  days: number[];
  weeks: OrbWeek[];
  missingPdl: number[];
  skipped: number;
  hiddenDays: number;
  signals: OrbProSignal[];
  skippedSetups: OrbProSkippedSetup[];
  ranges: OrbProRangeInfo[];
  summary: OrbProSummary;
  filters: Record<number, Record<string, number>>;
};

export type FlashInsight = {
  index: Index;
  resolution: number;
  source: "chart" | "rest" | "unavailable";
  verified: number;
  excluded: number;
  problem?: string;
  candles: number;
  last: number;
  close: number;
  volume?: number;
  orbProSignals?: OrbProSignal[];
  orbProSkippedSetups?: OrbProSkippedSetup[];
  orbProVwap?: number;
  orbProRanges?: OrbProRangeInfo[];
  orbProSummary?: OrbProSummary;
  orbAutoBacktest?: OrbAutoBacktest;
  autoFib?: AutoFibResult;
  sma9?: number;
  ema9?: number;
  ema15?: number;
  picks: FlashPick[];
  selected?: string;
  market?: FlashMarket;
  socket?: string;
  tick?: number;
};
