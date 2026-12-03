import type { Frame, Rect } from "../schemas/ipc";
export type Direction = "bullish" | "bearish" | "sideways";
export type QuoteLevel = {
  value: number;
  unit: "index points" | "option premium points";
  observedAt: number;
};
export type Zone = { low: QuoteLevel; high: QuoteLevel };
export type Candle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
};
export type ChartContext = {
  instrument: string;
  timeframeMinutes: number;
  observedAt: number;
  candles: readonly Candle[];
};
export type Feature = {
  kind: string;
  zone?: Zone;
  direction?: Direction;
  evidence: string;
};
export type OptionStrike = {
  strike: number;
  callOI?: number;
  putOI?: number;
  callChange?: number;
  putChange?: number;
};
export type OptionChain = {
  instrument: string;
  observedAt: number;
  strikes: readonly OptionStrike[];
  pcr?: number;
};
export type CalibratedProbability = {
  value: number;
  sampleSize: number;
  historicalValidationId: string;
  forwardValidationId: string;
  calibratedAt: number;
};
export type Setup = {
  name: string;
  signal: "CE" | "PE" | "WAIT" | "NO TRADE";
  direction?: Direction;
  entry?: Zone;
  confirmation?: string;
  stop?: QuoteLevel;
  targets?: readonly QuoteLevel[];
  riskReward?: number;
  invalidation?: string;
  confidence?: number;
  probability?: CalibratedProbability;
  expectedMomentum?: string;
  reasonsFor: readonly string[];
  reasonsAgainst: readonly string[];
};
export type AnalysisResult = {
  market?: {
    instrument?: string;
    timeframe?: string;
    direction?: Direction;
    sentiment?: string;
    momentum?: string;
    volatility?: string;
    observedAt?: number;
  };
  levels?: Partial<
    Record<
      | "previousHigh"
      | "previousLow"
      | "previousClose"
      | "previousMidpoint"
      | "dayHigh"
      | "dayLow"
      | "openingHigh"
      | "openingLow",
      QuoteLevel
    >
  > & {
    support?: readonly Zone[];
    resistance?: readonly Zone[];
    supply?: readonly Zone[];
    demand?: readonly Zone[];
  };
  structure?: readonly Feature[];
  options?: OptionChain;
  setup?: Setup;
};
export interface Engine<Input, Output> {
  run(input: Input, signal: AbortSignal): Promise<Output>;
}
export type OcrText = { text: string; rect: Rect };
export type AxisCalibration = {
  priceAtTop: number;
  priceAtBottom: number;
  axis: Rect;
};
export type StrategyMatch = { strategy: string; evidence: readonly Feature[] };
export type SimulatedFill = {
  timestamp: number;
  price: number;
  quantity: number;
  side: "buy" | "sell";
};
export type Results = {
  fills: readonly SimulatedFill[];
  endingCapital: number;
};
export interface FutureEngines {
  chartOcr: Engine<Frame, readonly OcrText[]>;
  candleRecognition: Engine<
    { frame: Frame; axis: AxisCalibration },
    readonly Candle[]
  >;
  priceAxis: Engine<readonly OcrText[], AxisCalibration>;
  localVision: Engine<Frame, AnalysisResult>;
  optionChainScanner: Engine<Frame, readonly OcrText[]>;
  oiParser: Engine<readonly OcrText[], OptionChain>;
  marketStructure: Engine<ChartContext, readonly Feature[]>;
  liquidity: Engine<ChartContext, readonly Feature[]>;
  fairValueGap: Engine<ChartContext, readonly Feature[]>;
  orderBlocks: Engine<ChartContext, readonly Feature[]>;
  strategyDetection: Engine<
    { chart: ChartContext; features: readonly Feature[] },
    readonly StrategyMatch[]
  >;
  setupGeneration: Engine<readonly StrategyMatch[], Setup>;
  confidenceScoring: Engine<Setup, number>;
  probabilityCalibration: Engine<
    { historical: Results; forward: Results },
    CalibratedProbability
  >;
  paperTrading: Engine<{ setup: Setup; capital: number }, Results>;
  backtesting: Engine<
    { chart: ChartContext; strategy: string; capital: number },
    Results
  >;
  strategyDiscovery: Engine<readonly Results[], readonly StrategyMatch[]>;
  reporting: Engine<Results, { summary: string; generatedAt: number }>;
}
