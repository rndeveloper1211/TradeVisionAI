import { z } from "zod";
import { indices, type Index } from "../indices";
import { parameters } from "./config";
import { backtestModeSchema, backtestRiskSchema } from "./backtest-risk";
import { bigBarEmaConfigSchema } from "./big-bar-ema";
import { orbProConfigSchema } from "./orb-pro";
import type { Run } from "./engine";
import type { compareBars, Candle } from "../chart-strategies";
const toolbarLayer = z.enum([
  "levels",
  "orb",
  "bigbar",
  "sweep",
  "fvg",
  "scalp",
  "structure",
]);
export type ToolbarLayer = z.infer<typeof toolbarLayer>;
export const researchRequest = z
  .object({
    type: z.literal("research"),
    mode: z.enum(["Angel One", "INDmoney", "Hybrid"]),
    follow: z.boolean(),
    indices: z.array(z.enum(indices)).min(1).max(6),
    selected: z.array(z.string().max(60)).min(1).max(10),
    settings: parameters,
    draw: z.boolean(),
    tab: z.string().uuid().optional(),
    clear: z.boolean().optional(),
    paper: z.boolean().optional(),
    toolbar: z.literal(true).optional(),
    confirmOrb: z.boolean().optional(),
    orbPro: orbProConfigSchema.optional(),
    bigBarEma: bigBarEmaConfigSchema.optional(),
    precisionSweep: z.boolean().optional(),
    showHistory: z.boolean().optional(),
    previousSession: z.boolean().optional(),
    layers: z.array(toolbarLayer).max(7).optional(),
    hiddenLayers: z.array(toolbarLayer).max(7).optional(),
    stopPoints: z.number().positive().max(100000).optional(),
  })
  .strict();
export const chartHistoryRequest = z
  .object({
    type: z.literal("chartHistory"),
    tab: z.string().uuid().optional(),
    layers: z.array(toolbarLayer).max(7),
    structureSource: z.enum(["Angel", "Hybrid"]).optional(),
    precisionSweep: z.boolean().optional(),
    hiddenLayers: z.array(toolbarLayer).max(7).optional(),
    includeHistory: z.boolean(),
    showAllSetups: z.boolean().optional(),
    excludeOpen: z.number().int().positive().optional(),
    stopPoints: z.number().positive().max(100000).optional(),
    clear: z.boolean().optional(),
  })
  .strict();
export type ChartHistoryRequest = z.infer<typeof chartHistoryRequest>;
export type ChartHistoryReport = {
  checks?: {
    date: string;
    angel: number;
    reference: number;
    ind: number;
    expected: number;
    missing: number;
    firstMissing?: string;
    different: number;
    maxDelta: number;
    reason: string;
  }[];
  indSessions?: number;
  resolution: string;
  sessions: number;
  skipped: number;
  objects: number;
  setups: number;
  first?: number;
  last?: number;
  compact?: boolean;
  issue?: string;
};
export const chartBacktestRequest = z
  .object({
    type: z.literal("chartBacktest"),
    flashHistory: z.enum(["chart", "indstocks"]).optional(),
    confirmOrb: z.boolean().optional(),
    orbPro: orbProConfigSchema.optional(),
    bigBarEma: bigBarEmaConfigSchema.optional(),
    mode: backtestModeSchema.optional(),
    risk: backtestRiskSchema.optional(),
    precisionSweep: z.boolean().optional(),
    tab: z.string().uuid().optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    layers: z.array(z.enum(["orb", "bigbar", "sweep", "fvg", "scalp"])).max(5),
    stopPoints: z.number().positive().max(100000).optional(),
    draw: z.boolean(),
    clear: z.boolean().optional(),
  })
  .strict();
export type ChartBacktestRequest = z.infer<typeof chartBacktestRequest>;

export function restrictFlashBacktest(request: ChartBacktestRequest): ChartBacktestRequest {
  if (!request.flashHistory) return request;
  return {
    ...request,
    layers: request.layers.filter((layer) => layer === "orb"),
    bigBarEma: undefined,
    orbPro: request.orbPro && { ...request.orbPro, rangeMinutes: 15 },
  };
}
export type Request = z.infer<typeof researchRequest>;
export type Report = {
  historical?: boolean;
  /** Viewing only earlier session marks; never a live candidate path. */
  historyView?: boolean;
  previousSession?: { open?: number; objects?: number; issue?: string };
  /** Price mismatch; independent Angel One chart references only, never actionable. */
  chartOnly?: string;
  socket?: string;
  liveBar?: Candle;
  source?: Request["mode"];
  candidates?: import("../daily-trade").Candidate[];
  pick?: import("../daily-trade").DailyTrade;
  dailyIssue?: string;
  minutes?: Candle[];
  legend?: Omit<Candle, "time" | "volume">;
  index: Index;
  asOf: number;
  run?: Run;
  issue?: string;
  comparison?: ReturnType<typeof compareBars>;
  hybrid?: ReturnType<typeof compareBars>;
  developing?: Candle;
  overlay?: string;
  symbol?: string;
  visible?: number;
};
