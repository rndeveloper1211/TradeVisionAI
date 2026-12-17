import { expect, it } from "vitest";
import { defaults } from "../src/shared/research/config";
import { simulateReferences } from "../src/shared/research/performance";
import { indicators } from "../src/shared/research/indicators";
import type { Signal } from "../src/shared/research/engine";
const start = Date.parse("2025-01-02T09:15:00+05:30") / 1000;
const row = (i: number, open = 100, high = 101, low = 99, close = 100) => ({
  time: start + i * 60,
  open,
  high,
  low,
  close,
});
const settings = { ...defaults, costPoints: 1, slippagePoints: 0.1 };
it.each([1, -1] as const)(
  "checks gaps, ambiguous exits and costs for side %i",
  (side) => {
    const signal: Signal = {
      strategy: "test",
      version: "1",
      side,
      entry: 100,
      stop: 100 - side * 5,
      target: 100 + side * 10,
      confirmed: start,
      detected: start - 60,
      execution: { time: start, price: 100 + side * 0.1 },
    };
    const run = (next: ReturnType<typeof row>) =>
      simulateReferences([signal], [row(0), next], settings)[0];
    expect(run(row(1, 100, 112, 88))?.net).toBeCloseTo(-6.2);
    expect(run(row(1, 100 - side * 8, 112, 88))?.net).toBeCloseTo(-9.2);
    expect(run(row(1, 100 + side * 11, 112, 88))?.net).toBeCloseTo(8.8);
    expect(run(row(2, 100, 112, 88))).toBeUndefined();
  },
);
it("checks initial EMA, prior Wilder ATR and a missing-volume interruption", () => {
  const calc = indicators({ ...defaults, atr: 2, bigFast: 2 });
  const a = calc({ ...row(0), volume: 1 });
  const b = calc({ ...row(1, 104, 105, 103, 104), volume: 3 });
  const c = calc(row(2, 105, 106, 104, 105));
  expect(a.fast).toBeNaN();
  expect(b.fast).toBe(102);
  expect(c.fast).toBe(104);
  expect(c.atr).toBe(3.5);
  expect(b.vwap).toBe(103);
  expect(calc({ ...row(3), volume: 1 }).vwap).toBeNaN();
});
