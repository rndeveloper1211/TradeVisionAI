import { z } from "zod";

const points = z.number().finite().min(0.01).max(100000).multipleOf(0.01);
const cost = z.number().finite().min(0).max(100000).multipleOf(0.01);
export const backtestRiskSchema = z
  .object({
    rewardRisk: z.number().finite().min(0.1).max(10).multipleOf(0.01),
    premiumStopPoints: points,
    lots: z.number().int().min(1).max(100),
    roundTripFee: cost,
    slippagePerSide: cost,
  })
  .strict()
  .refine((r) => r.slippagePerSide < r.premiumStopPoints, {
    message: "Slippage must be smaller than the premium stop distance.",
  });
export type BacktestRisk = z.infer<typeof backtestRiskSchema>;
export const defaultBacktestRisk: BacktestRisk = {
  rewardRisk: 2,
  premiumStopPoints: 10,
  lots: 1,
  roundTripFee: 0,
  slippagePerSide: 0,
};
export const backtestModeSchema = z.enum(["index", "option-premium"]);
export type BacktestMode = z.infer<typeof backtestModeSchema>;
