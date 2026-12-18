import { z } from "zod";
import { indices, type Bar } from "./indices";
import { aggregate, smooth } from "./research/indicators";
import { dayOpen } from "./chart-strategies";
import type { Chain } from "./chain";

export const dailySchema = z.object({
  index: z.enum(indices),
  strategy: z.string(),
  time: z.number().int(),
  minutes: z.number().positive(),
  direction: z.enum(["Long", "Short"]),
  entry: z.number().positive(),
  stop: z.number().positive(),
  target: z.number().positive(),
  source: z.enum(["INDmoney", "Hybrid", "Angel One"]),
  version: z.string(),
  validation: z.literal("Verified"),
  ratio: z.number().positive(),
  score: z.number().min(0).max(100),
  confirmations: z.array(z.string()),
  evidence: z.array(z.string()),
});
export type DailyTrade = z.infer<typeof dailySchema>;
export type Candidate = Omit<
  DailyTrade,
  "ratio" | "score" | "confirmations" | "evidence"
> & {
  trend: boolean;
  ema: boolean;
  volume: boolean;
  clean: boolean;
  option?: boolean;
};
export const tradingDay = (time: number) => Math.floor((time + 19800) / 86400);
export const minimumScore = 70;
export function continuousSession(rows: Bar[], now: number, step = 60) {
  const open = dayOpen(now),
    today = rows.filter((b) => b.time >= open);
  return (
    now >= open + step &&
    now < open + 22500 &&
    ![0, 6].includes(new Date(open * 1000).getUTCDay()) &&
    today.length === Math.floor((now - open) / step) &&
    today.every((b, i) => b.time === open + i * step)
  );
}
export function evidence(
  rows: Bar[],
  base: number,
  higher: number,
  d: number,
  risk: number,
) {
  const fast = smooth(9),
    slow = smooth(15);
  let diff = NaN;
  for (const b of rows) diff = fast(b.close) - slow(b.close);
  const bar = rows.at(-1)!;
  const h = aggregate(rows, higher, base).at(-1);
  const prior = rows.slice(-11, -1);
  const mean = prior.reduce((s, b) => s + b.high - b.low, 0) / prior.length;
  return {
    trend: !!h && h.time >= dayOpen(bar.time) && d * (h.close - h.open) > 0,
    ema: d * diff > 0,
    // Both callers evaluate spot indices. Reported index volume does not
    // establish executions at that price. Verified ATM option liquidity may
    // earn the existing confirmation bonus separately via confirms().
    volume: false,
    clean:
      prior.length === 10 &&
      risk > 0 &&
      risk <= 3 * mean &&
      d * (bar.close - bar.open) > 0,
  };
}
export function confirms(chain: Chain, c: Candidate, now: number) {
  if (
    chain.index !== c.index ||
    now - chain.received > 15 ||
    chain.received > now ||
    Math.abs(chain.spot - c.entry) > Math.abs(c.entry - c.stop)
  )
    return false;
  const atm = chain.rows
    .slice()
    .sort(
      (a, b) =>
        Math.abs(a.strike - chain.spot) - Math.abs(b.strike - chain.spot),
    )[0];
  const leg = c.direction === "Long" ? atm?.CE : atm?.PE;
  return (
    !!leg &&
    (leg.volume ?? 0) > 0 &&
    (leg.oi ?? 0) > 0 &&
    (leg.bid ?? 0) > 0 &&
    (leg.ask ?? 0) >= leg.bid! &&
    (leg.ask! - leg.bid!) / leg.bid! <= 0.05 &&
    (leg.delta ?? 0) * (c.direction === "Long" ? 1 : -1) > 0
  );
}
export function chooseDailyTrade(
  current: DailyTrade | undefined,
  batch: Candidate[],
  now: number,
) {
  if (current && tradingDay(current.time) === tradingDay(now)) return current;
  const open = dayOpen(now);
  if (
    now < open ||
    now >= open + 22500 ||
    [0, 6].includes(new Date(open * 1000).getUTCDay())
  )
    return;
  const valid = batch.filter(
    (c) =>
      c.validation === "Verified" &&
      Number.isSafeInteger(c.time) &&
      Number.isFinite(c.minutes) &&
      c.minutes > 0 &&
      c.time > open &&
      now >= c.time &&
      now - c.time < Math.min(90, c.minutes * 60) &&
      [c.stop, c.target, c.entry].every((n) => Number.isFinite(n) && n > 0) &&
      (c.direction === "Long"
        ? c.stop < c.entry && c.entry < c.target
        : c.stop > c.entry && c.entry > c.target),
  );
  const ranked: DailyTrade[] = [];
  for (const c of valid) {
    const risk = Math.abs(c.entry - c.stop),
      ratio = Math.abs(c.target - c.entry) / risk;
    const peers = valid.filter((x) => x.index === c.index && x.time === c.time);
    if (peers.some((x) => x.direction !== c.direction)) continue;
    const confirmations = [...new Set(peers.map((x) => x.strategy))].sort();
    const strong = confirmations.some((n) => /Big Bar|ORB|Sweep/.test(n));
    const evidence: string[] = [];
    function points(name: string, n: number) {
      if (n) evidence.push(name + " +" + n);
      return n;
    }
    const score =
      points("Higher trend", c.trend ? 25 : 0) +
      points("Setup", strong ? 20 : confirmations.length > 1 ? 15 : 10) +
      points("EMA 9/15", c.ema ? 15 : 0) +
      points(
        c.option ? "ATM liquidity" : "Volume",
        c.option || c.volume ? 15 : 0,
      ) +
      points("R/R", ratio >= 2 - 1e-9 ? 15 : 0) +
      points("Entry", c.clean ? 10 : 0);
    if (score >= minimumScore && Number.isFinite(ratio)) {
      const parsed = dailySchema.safeParse({
        ...c,
        ratio,
        score,
        confirmations,
        evidence,
      });
      if (parsed.success) ranked.push(parsed.data);
    }
  }
  return ranked.sort(
    (a, b) =>
      b.score - a.score ||
      b.confirmations.length - a.confirmations.length ||
      b.ratio - a.ratio ||
      a.index.localeCompare(b.index) ||
      a.strategy.localeCompare(b.strategy),
  )[0];
}
