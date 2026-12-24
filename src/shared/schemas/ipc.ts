import {indChartRequest,type IndSnapshot} from "../research/ind-chart";
import { chainRequest, autoRequest, type ChainView, type Pair } from "../chain";
import { premiumFeed, type PremiumBar } from "../premium";
import { indexCommand, indexInstrumentsRequest, type IndexMasterRow, type Snapshot } from "../indices";
import {researchRequest,chartHistoryRequest,chartBacktestRequest,type ChartHistoryReport,type Report} from "../research/request";
import { z } from "zod";
import type { CaptureStatus } from "../types/capture";
import type { WindowInsets } from "../utils/geometry";
import type { ChartOhlc } from "../utils/chart-ohlc";
import { settingsSchema } from "./settings";
import { fibPulseConfigSchema, fibV3ConfigSchema } from "../research/fib-v3-config";
import type { FibV3ChartResult } from "../research/fib-v3";
import {
  displayModeSchema,
  workspaceUpdateSchema,
  type WorkspacePreferences,
} from "./workspace";
export const rectSchema = z
  .object({
    x: z.number().int().min(0).max(32768),
    y: z.number().int().min(0).max(32768),
    width: z.number().int().min(1).max(32768),
    height: z.number().int().min(1).max(32768),
  })
  .strict();
export type Rect = z.infer<typeof rectSchema>;
const id = z.string().uuid();
export const commandSchema = z.discriminatedUnion("type", [
  ...indexCommand.options,
  indChartRequest,
  z.object({
    type: z.literal("fibV3Draw"),
    tab: id,
    clear: z.boolean(),
    alerts: z.boolean().optional(),
    config: z.union([fibPulseConfigSchema, fibV3ConfigSchema]),
  }).strict(),
  z.object({ type: z.literal("flashWicks"), tab: id }).strict(),
  z.object({
    type: z.literal("flashDraw"),
    fibOnly: z.boolean().optional(),
    confirmOrb: z.boolean().optional(),
    autoFib: z.boolean().optional(),
    orbPro: chartBacktestRequest.shape.orbPro,
    tab: id,
    clear: z.boolean(),
    layers: z.array(z.literal("orb")).max(1).optional(),
    clean: z.boolean().optional(),
    focus: z.string().max(80).optional(),
  }).strict(),
  indexInstrumentsRequest,
  z.object({type: z.literal("premiumDiagnostics"), test: z.boolean()}).strict(),
  researchRequest,
  chartHistoryRequest,
  chartBacktestRequest,
  premiumFeed,
  chainRequest,
  autoRequest,
  z
    .object({
      type: z.enum([
        "state",
        "back",
        "forward",
        "refresh",
        "resetZoom",
        "stopLoad",
        "fixture",
        "external",
        "clearData",
        "logout",
        "select",
        "customChart",
        "plotDailyLevels",
        "scanOrb",
        "scanFvg",
        "scanScalp",
        "scanBigBar",
        "scanSweep",
        "scanStructure",
        "chartWindow",
        "latestChart",
        "fullTab",
        "clearRegion",
        "start",
        "pause",
        "resume",
        "stop",
        "capture",
        "analyze",
        "both",
        "chooseDir",
        "openBacktestReports",
        "deleteHistory",
        "history",
      ]),
    })
    .strict(),
  z
    .object({
      type: z.literal("toggleDrawings"),
      group: z.enum(["levels", "orb", "fvg", "scalp", "bigbar", "sweep", "structure"]),
      visible: z.boolean(),
      researchOnly: z.boolean().optional(),
      tab: id.optional(),
    })
    .strict(),
  z
    .object({ type: z.literal("new"), url: z.string().max(4096).optional() })
    .strict(),
  z
    .object({
      type: z.literal("indCandles"),
      code: z.string().regex(/^(NSE|BSE)_\d{1,12}$/),
      minutes: z.union([
        z.literal(1),
        z.literal(3),
        z.literal(5),
        z.literal(15),
      ]),
      token: z.string().regex(/^[!-~]{1,8192}$/),
    })
    .strict(),
  z.object({ type: z.enum(["switch", "close"]), id }).strict(),
  z.object({ type: z.literal("navigate"), url: z.string().max(4096) }).strict(),
  z
    .object({ type: z.literal("zoom"), zoom: z.number().min(0.5).max(2) })
    .strict(),
  z
    .object({ type: z.literal("workspace"), changes: workspaceUpdateSchema })
    .strict(),
  z
    .object({ type: z.literal("displayMode"), mode: displayModeSchema })
    .strict(),
  z
    .object({
      type: z.literal("bounds"),
      revision: z.number().int().nonnegative(),
      bounds: rectSchema.nullable(),
    })
    .strict(),
  z.object({ type: z.literal("settings"), settings: settingsSchema }).strict(),
  z
    .object({
      type: z.literal("historyItem"),
      name: z.string().regex(/^tv-[\da-f-]+\.jpg$/),
    })
    .strict(),
]);
export const selectionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.enum(["ready", "autoFit"]) }).strict(),
  z.object({ type: z.literal("cancel") }).strict(),
  z.object({ type: z.literal("approve"), rect: rectSchema }).strict(),
]);
export type Command = z.infer<typeof commandSchema>;
export type SelectionCommand = z.infer<typeof selectionSchema>;
export type SelectionResult =
  | {
      bounds: Rect;
      chartFrame: Rect;
      surface: Rect;
      initial: Rect | null;
      suggested: Rect;
    }
  | { error: string; boundary?: Rect }
  | null;
export type Tab = {
  id: string;
  title: string;
  url: string;
  loading: boolean;
  secure: boolean;
  zoom: number;
  back: boolean;
  forward: boolean;
  error: string;
};
export type Scan = {
  status: "stopped" | "running" | "paused" | "waiting";
  next: number | null;
  last: number | null;
  total: number;
  skipped: number;
  duration: number | null;
  analysis: string;
  analysisData?: ChartOhlc;
  error: string;
};
export type HistoryItem = { name: string; modified: number; bytes: number };
export type DailyLevels = {
  symbol: string;
  session: string;
  high: number;
  low: number;
  close: number;
  midpoint: number;
};
export type DailyLevelsStatus =
  | { state: "loading" }
  | { state: "failed"; error: string }
  | { state: "plotted"; levels: DailyLevels };
export type FiveMinuteStatus =
  | { state: "loading" }
  | { state: "failed"; error: string }
  | { state: "complete"; detail: string; filename: string };
export type State = {
  offlineBrokerTest?: boolean;
  tabs: Tab[];
  active: string | null;
  workspace: WorkspacePreferences;
  window: {
    fullscreen: boolean;
    maximized: boolean;
    minimized: boolean;
    viewport: Rect | null;
    insets: WindowInsets;
  };
  layoutRevision: number;
  region: Rect | null;
  captureStatus: CaptureStatus;
  dailyLevels?: DailyLevelsStatus;
  orb?: FiveMinuteStatus;
  bigbar?: FiveMinuteStatus;
  sweep?: FiveMinuteStatus;
  scalp?: FiveMinuteStatus;
  fvg?: FiveMinuteStatus;
  scan: Scan;
  settings: z.infer<typeof settingsSchema>;
  error: string;
};
export type Frame = {
  url: string;
  time: number;
  width: number;
  height: number;
};
export type CandleFeed = {
  feed: string;
  bars: (ChartOhlc & { time: number })[];
  stop?: boolean;
};
export type PremiumDiagnostics = {
  connected: boolean;
  verified: boolean;
  testing: boolean;
  progress: string;
  checks: Partial<Record<"profile" | "index" | "currentExpiry" | "currentContracts" | "currentCandles" | "expiredExpiry" | "expiredContracts" | "expiredCandles", string>>;
};
export type Result =
  | {
      ok: true;
      research?:Report[];
      indChart?:IndSnapshot;
      flashStatus?:string;
      flashInsight?:import("../research/flash").FlashInsight;
      fibV3?: FibV3ChartResult;
      chartHistory?: ChartHistoryReport;
      chartBacktest?: import("../research/toolbar-backtest").BacktestReport;
      backtestFiles?: import("../research/toolbar-backtest").BacktestFiles;
      backtestFileIssue?: string;
      layoutAck?: { revision: number; viewport: Rect | null; active: string | null };
      state?: State;
      indFeed?: CandleFeed;
      indices?: Snapshot;
      diagnostics?: PremiumDiagnostics;
      indexInstruments?: IndexMasterRow[];
      premium?: PremiumBar[];
      chainView?: ChainView;
      autoPair?: Pair;
      liveKeys?: {
        candle?: CandleFeed["bars"][number];
        symbol?: string;
        resolution?: string;
        historyRange?: string;
        historyClose?: string;
        latestVisible?: boolean;
        feed: string;
        bigbar: string;
        sweep: string;
        levels: string;
        orb: string;
        fvg: string;
        structure: string;
        scalp: string | null;
      };
      history?: HistoryItem[];
      frame?: Frame;
      directory?: string;
    }
  | { ok: false; error: string; backtestFiles?: import("../research/toolbar-backtest").BacktestFiles; backtestFileIssue?: string };
export interface Bridge {
  command(command: Command): Promise<Result>;
  onState(listener: (state: State) => void): () => void;
  onFrame(listener: (frame: Frame | null) => void): () => void;
  onTone(listener: (tone: "soft" | "bright") => void): () => void;
  selection(command: SelectionCommand): Promise<SelectionResult>;
}
