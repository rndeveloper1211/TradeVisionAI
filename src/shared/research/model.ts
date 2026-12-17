import type { Candle } from "../chart-strategies";
import type { Point } from "./indicators";
import type { Settings } from "./config";
import type { BreakoutAttempt } from "../market-intelligence/types";
export type Side = 1 | -1;
export const sides: Side[] = [1, -1];
export const extreme = (b: Candle, d: Side) => (d === 1 ? b.high : b.low);
export const opposite = (b: Candle, d: Side) => (d === 1 ? b.low : b.high);
export const beyond = (a: number, b: number, d: Side) => d * (a - b) > 0;
export const aligned = (b: Candle, d: Side) => beyond(b.close, b.open, d);
export type Level = { high: number; low: number };
export type Zone = {
  name: string;
  from: number;
  to: number;
  high: number;
  low: number;
  state?: "fresh" | "mitigated" | "invalidated" | "expired";
  side?: Side;
};
export type Setup = {
  side: Side;
  detected: number;
  stop: number;
  target?: number;
  t1?: number;
  note?: string;
  /** Originating price-action evidence, not execution authority. */
  breakout?: BreakoutAttempt;
};
export type Context = {
  p: Settings;
  b: Point;
  prev?: Point;
  history: Point[];
  today: Point[];
  now: number;
  step: number;
  opening?: Level;
  prior?: Level & { close: number };
  highs: number[];
  lows: number[];
  /** Knowledge times aligned with the confirmed swing arrays. */
  highKnownSecs?: number[];
  lowKnownSecs?: number[];
  lower: Candle[];
  higher?: Candle;
  zones: Zone[];
};
export type Evaluate = (c: Context) => Setup | string | undefined;
export type Module = { name: string; version: string; create: () => Evaluate };
export const swing = (c: Context, d: Side) =>
  (d === 1 ? c.lows : c.highs).at(-1);
export const breakLevel = (c: Context, d: Side) =>
  (d === 1 ? c.highs : c.lows).at(-1);
export const buffer = (c: Context, d: Side, v: number) =>
  v - d * c.p.buffer * c.b.atr;
export const noVolume = "Reliable session volume unavailable";
export function liquidity(c: Context, d: Side) {
  const levels = [
    ...(d === 1 ? c.highs : c.lows),
    ...[c.opening, c.prior].flatMap((l) =>
      l ? [d === 1 ? l.high : l.low] : [],
    ),
  ];
  return levels
    .filter((l) => beyond(l, c.b.close, d))
    .sort((a, b) => d * (a - b))[0];
}
export function touch(b: Candle, level: number, tolerance: number) {
  return b.low <= level + tolerance && b.high >= level - tolerance;
}
