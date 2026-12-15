import { it, expect } from "vitest";
import { morningScalps } from "../src/main/browser/five-minute-patterns";

const start = Date.UTC(2026, 11, 10, 3, 45) / 1000;
const bars = [
  [100, 101, 99, 100],
  [100, 107, 100, 106],
  [106, 109, 104, 108],
  [108, 109, 102, 105],
  [105, 111, 104, 110],
  [110, 122, 105, 120],
  [120, 126, 118, 125],
].map(([open, high, low, close], i) => ({
  time: start + i * 300,
  open: open!,
  high: high!,
  low: low!,
  close: close!,
}));
it("waits for the close and checks the two targets independently", () => {
  expect(morningScalps(bars, start + 1499, 300)).toEqual([]);
  expect(morningScalps(bars, start + 1500, 300)[0]).toMatchObject({
    entry: 110,
    stop: 102,
    t1: 120,
    t2: 125,
    first: "pending",
    second: "pending",
  });
  expect(morningScalps(bars, start + 1800, 300)[0]).toMatchObject({
    first: "hit",
    second: "pending",
  });
  expect(morningScalps(bars, start + 2100, 300)[0]).toMatchObject({
    first: "hit",
    second: "hit",
  });
});
it("mirrors short signals, respects the configured stop and flags uncertain outcomes", () => {
  const reversed = bars.map((b) => ({
    ...b,
    open: 220 - b.open,
    close: 220 - b.close,
    low: 220 - b.high,
    high: 220 - b.low,
  }));
  expect(morningScalps(reversed, start + 2100, 300, 4)[0]).toMatchObject({
    side: "Short",
    stop: 114,
    t1: 100,
    t2: 95,
    first: "ambiguous",
    second: "stop",
  });
});
it("skips early 1m signals, missing history and post-cutoff confirmations", () => {
  const minute = bars.map((b, i) => ({ ...b, time: start + i * 60 }));
  expect(morningScalps(minute, start + 3600, 60)).toEqual([]);
  expect(morningScalps(bars.slice(1), start + 3600, 300)).toEqual([]);
  const prefix = Array.from({ length: 17 }, (_, i) => ({
    ...bars[0]!,
    time: start + i * 300,
  }));
  expect(
    morningScalps(
      [...prefix, ...bars.map((b) => ({ ...b, time: b.time + 17 * 300 }))],
      start + 7500,
      300,
    ),
  ).toEqual([]);
});
