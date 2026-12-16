import { z } from "zod";
import { indices, type Bar, type Index } from "./indices";
import type { premiumFeed, Side, Trade } from "./premium";
export type ChainIntent = {
  index: Index;
  expiry: string;
  itm: boolean;
  step: number;
};
export type Pair = z.infer<typeof premiumFeed>;
export type Leg = {
  id: string;
  symbol: string;
  price?: number;
  oi?: number;
  change?: number;
  volume?: number;
  iv?: number;
  delta?: number;
  gamma?: number;
  theta?: number;
  vega?: number;
  bid?: number;
  ask?: number;
};
export type Strike = { strike: number; CE?: Leg; PE?: Leg };
export type Chain = {
  index: Index;
  expiry: string;
  expiries: string[];
  spot: number;
  rows: Strike[];
  received: number;
};
export type ChartSelection = { strike: number; side: Side };
export type ChainView = {
  chain: Chain;
  selected: ChartSelection;
  bars: Bar[];
  chartError?: string;
};
export type Overlay = {
  index: Index;
  side: Side;
  strike: number;
  expiry: string;
  signalTime: number;
  trade?: Trade;
};
const index = z.enum(indices),
  expiry = z.string().date().optional();
export const chainRequest = z
  .object({
    type: z.literal("optionChain"),
    index,
    expiry,
    side: z.enum(["CE", "PE"]),
    strike: z.number().finite().positive().optional(),
    itm: z.boolean(),
  })
  .strict();
export const autoRequest = z
  .object({
    type: z.literal("autoPremium"),
    index,
    expiry,
    itm: z.boolean(),
    step: z.number().positive().max(100000),
  })
  .strict();

export function nearest(rows: Strike[], spot: number) {
  return rows.reduce((a, b) =>
    Math.abs(b.strike - spot) <= Math.abs(a.strike - spot) ? b : a,
  );
}
export function pickStrike(
  rows: Strike[],
  spot: number,
  side: Side,
  itm: boolean,
) {
  if (!rows.length || spot < rows[0]!.strike || spot > rows.at(-1)!.strike)
    return;
  const atm = nearest(rows, spot);
  return rows[rows.indexOf(atm) + (itm ? (side === "CE" ? -1 : 1) : 0)];
}
export function selectPair(
  chain: Chain,
  ref: number,
  step: number,
  itm: boolean,
): Pair {
  const base = Math.round(ref / step) * step;
  const find = (side: Side) => {
    const strike = Number(
      (base + (itm ? (side === "CE" ? -step : step) : 0)).toFixed(2),
    );
    const leg = chain.rows.find((r) => r.strike === strike)?.[side];
    if (!leg)
      throw Error(
        "Missing " +
          strike +
          " " +
          side +
          " in chain. Check the strike interval.",
      );
    return { id: leg.id, strike };
  };
  return {
    type: "premiumFeed",
    index: chain.index,
    expiry: chain.expiry,
    CE: find("CE"),
    PE: find("PE"),
  };
}
// Local Taylor approximation. Do not substitute estimates for feed prices.
export function sensitivity(leg: Leg, move: number, iv: number, days: number) {
  if (![move, iv, days].every(Number.isFinite) || days < 0) return;
  if (
    (move && (leg.delta === undefined || leg.gamma === undefined)) ||
    (iv && leg.vega === undefined) ||
    (days && leg.theta === undefined)
  )
    return;
  return (
    (leg.delta ?? 0) * move +
    0.5 * (leg.gamma ?? 0) * move * move +
    (leg.vega ?? 0) * iv +
    (leg.theta ?? 0) * days
  );
}
export function metrics(rows: Strike[]) {
  const totals = (side: Side) => {
    const legs = rows.map((r) => r[side]);
    const total = (k: "volume" | "oi" | "change") =>
      legs.length > 0 && legs.every((l) => l?.[k] !== undefined)
        ? legs.reduce((a, l) => a + l![k]!, 0)
        : undefined;
    const max = rows
      .filter((r) => (r[side]?.oi ?? 0) > 0)
      .sort((a, b) => b[side]!.oi! - a[side]!.oi!)[0];
    return {
      oi: total("oi"),
      volume: total("volume"),
      change: total("change"),
      peak: max?.strike,
    };
  };
  const CE = totals("CE"),
    PE = totals("PE");
  return {
    CE,
    PE,
    pcr: CE.oi && PE.oi !== undefined ? PE.oi / CE.oi : undefined,
  };
}
