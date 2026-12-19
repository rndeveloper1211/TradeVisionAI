import { z } from "zod";
import { indices } from "../indices";
import type { Candle } from "../chart-strategies";
import type { Zone } from "./model";
import { backtestRiskSchema, backtestModeSchema } from "./backtest-risk";
import type { BacktestReport, BacktestTrade } from "./toolbar-backtest";

export const indChartRequest = z
  .object({
    type: z.literal("indChart"),
    index: z.enum(indices),
    interval: z.union([
      z.literal(1),
      z.literal(5),
      z.literal(15),
      z.literal(30),
      z.literal(60),
    ]),
    layers: z.array(z.enum(["orb", "bigbar", "sweep", "fvg", "scalp"])).max(5),
    range: z
      .object({ from: z.string().length(10), to: z.string().length(10) })
      .strict()
      .optional(),
    replay: z
      .object({ mode: backtestModeSchema, risk: backtestRiskSchema })
      .strict()
      .optional(),
  })
  .strict();
export type IndRequest = z.infer<typeof indChartRequest>;
export type IndSnapshot = {
  bars: Candle[];
  developing?: Candle;
  zones: Zone[];
  signals: BacktestTrade[];
  asOf: number;
  socket: string;
  report: BacktestReport;
};
