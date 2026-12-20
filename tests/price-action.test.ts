import { expect, it } from "vitest";
import { priceSignals } from "../src/main/browser/price-action";
import { commandSchema } from "../src/shared/schemas/ipc";
import { liveKeys } from "../src/main/browser/live-chart";
import { isBigBar } from "../src/shared/priceDirection";

const start = Date.UTC(2026, 11, 15, 3, 45) / 1000;
const bar = (i: number, open = 100, high = 101, low = 99, close = 100) => ({
  time: start + i * 60,
  open,
  high,
  low,
  close,
});
const prior = Array.from({ length: 10 }, (_, i) => bar(i));
it("includes exactly 1.8 times median and 70% body with decimal prices", () => {
  const history = prior.map((_, i) => bar(i, 25700, 25700.5, 25699.5, 25700));
  const setup = bar(10, 25700, 25701.8, 25700, 25701.26);
  expect(isBigBar(history, setup)).toBe(true);
  expect(isBigBar(history, { ...setup, close: 25701.25 })).toBe(false);
  expect(isBigBar(history, { ...setup, high: 25701.79 })).toBe(false);
});
for (const mode of ["bigbar", "sweep"] as const) {
  const setup =
    mode === "bigbar"
      ? bar(10, 100, 104, 99.8, 103.9)
      : bar(10, 100, 100.8, 97, 100.5);
  const bars = [...prior, setup, bar(11, setup.close, 106, 100, 105)];
  it(
    mode + " requires a contiguous closed confirmation, with mirrored shorts",
    () => {
      expect(priceSignals(mode, bars, 60, start + 719, 8)).toEqual([]);
      expect(priceSignals(mode, bars, 60, start + 720, 8)[0]).toMatchObject({
        time: start + 720,
        side: "Long",
        entry: 105,
        stop: 97,
        t1: 115,
        t2: 120,
        first: "pending",
      });
      expect(
        priceSignals(
          mode,
          bars.filter((_, i) => i !== 3),
          60,
          start + 720,
          8,
        ),
      ).toEqual([]);
      const reversed = bars.map((b) => ({
        ...b,
        open: 200 - b.open,
        close: 200 - b.close,
        high: 200 - b.low,
        low: 200 - b.high,
      }));
      expect(priceSignals(mode, reversed, 60, start + 720, 8)[0]).toMatchObject(
        { side: "Short", stop: 103, t1: 85, t2: 80 },
      );
      expect(
        priceSignals(
          mode,
          [...bars, bar(12, 105, 117, 94, 100)],
          60,
          start + 780,
          8,
        )[0],
      ).toMatchObject({ first: "ambiguous", second: "stop" });
    },
  );
  it(mode + " rejects a two-sided sweep or unconfirmed setup", () => {
    expect(
      priceSignals(
        mode,
        [...prior, bar(10, 99, 105, 96, 100), bars[11]!],
        60,
        start + 720,
        8,
      ),
    ).toEqual([]);
    expect(
      priceSignals(mode, [...prior, setup, bar(11)], 60, start + 720, 8),
    ).toEqual([]);
  });
}
it("distinguishes historical, closed, delayed and fresh views for both buttons", () => {
  const view = {
    from: start,
    to: start + 750,
    resolution: "1",
    symbol: "NIFTY",
    last: start + 660,
    prices: [100],
  };
  expect(liveKeys(view, start + 750).feed).toBe("LIVE");
  expect(liveKeys({ ...view, last: 0 }, start + 750).feed).toBe("Waiting");
  expect(liveKeys(view, start + 86400).feed).toBe("History");
  expect(liveKeys(view, start + 23000).feed).toBe("Closed");
  for (const type of ["scanBigBar", "scanSweep"])
    expect(commandSchema.safeParse({ type }).success).toBe(true);
});
