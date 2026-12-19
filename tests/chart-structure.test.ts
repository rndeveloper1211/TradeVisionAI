import { expect, it } from "vitest";
import { marketStructure } from "../src/shared/research/chart-structure";
import { chartSetups, candidates } from "../src/main/browser/strategy-adapter";
import { drawings } from "../src/main/browser/research";
import { defaults } from "../src/shared/research/config";
import { evaluate, modules } from "../src/shared/research/engine";
import type { Request } from "../src/shared/research/request";
import { liveKeys } from "../src/main/browser/live-chart";

const open = Date.UTC(2026, 11, 18, 3, 45) / 1000,
  step = 300;
const bar = (i: number, o = 100, h = 102, l = 98, c = 100) => ({
  time: open + i * step,
  open: o,
  high: h,
  low: l,
  close: c,
});
const tape = Array.from({ length: 15 }, (_, i) => bar(i));
tape[5] = bar(5, 100, 106, 98, 100);
tape[10] = bar(10, 100, 102, 94, 100);
tape[14] = bar(14, 101, 102, 99, 100);
tape.push(bar(15, 100, 110, 99, 109));
const at = (length: number) => open + length * step;

it("confirms pivots only after three right-hand candles, never guesses levels on flat candles", () => {
  expect(
    marketStructure(tape, at(8), step).some((z) => z.name === "Resistance"),
  ).toBe(false);
  expect(marketStructure(tape, at(9), step)).toContainEqual(
    expect.objectContaining({
      name: "Resistance",
      high: 106,
      low: 106,
      from: bar(8).time,
    }),
  );
  expect(
    marketStructure(
      Array.from({ length: 20 }, (_, i) => bar(i)),
      at(20),
      step,
    ),
  ).toEqual([]);
});
it.each([1, -1] as const)(
  "creates a supply/demand zone on a confirmed displacement and removes it on a later close through the distal edge (%i)",
  (side) => {
    const convert = (b: ReturnType<typeof bar>) =>
      side === 1
        ? b
        : {
            ...b,
            open: 200 - b.open,
            high: 200 - b.low,
            low: 200 - b.high,
            close: 200 - b.close,
          };
    const name = side === 1 ? "Demand zone" : "Supply zone";
    const rows = tape.map(convert);
    expect(
      marketStructure(rows, at(16) - 1, step).some((z) => z.name === name),
    ).toBe(false);
    expect(marketStructure(rows, at(16), step)).toContainEqual(
      expect.objectContaining({
        name,
        side,
        state: "fresh",
        low: side === 1 ? 99 : 98,
        high: side === 1 ? 102 : 101,
        to: bar(15).time,
      }),
    );
    const touched = [...rows, convert(bar(16, 109, 110, 100, 105))];
    expect(marketStructure(touched, at(17), step)).toContainEqual(
      expect.objectContaining({ name, state: "mitigated" }),
    );
    expect(
      marketStructure(
        [...touched, convert(bar(17, 105, 106, 97, 98))],
        at(18),
        step,
      ).some((z) => z.name === name),
    ).toBe(false);
    expect(
      marketStructure(
        rows.filter((_, i) => i !== 7),
        at(16),
        step,
      ),
    ).toEqual([]);
  },
);

it("keeps toolbar layers isolated from research-lab signals and plots only closed, owned marks", () => {
  const req: Request = {
    type: "research",
    mode: "Hybrid",
    indices: ["NIFTY 50"],
    follow: true,
    selected: modules.map((m) => m.name),
    settings: defaults,
    draw: true,
    toolbar: true,
    layers: ["structure"],
  };
  const run = evaluate(tape, at(16), defaults, req.selected, 5);
  run.signals.push({
    strategy: "Unselected research strategy",
    version: "1",
    side: 1,
    confirmed: at(16),
    detected: at(16),
    entry: 109,
    stop: 100,
    target: 127,
  });
  chartSetups(run, req);
  expect(run.signals).toEqual([]);
  expect(candidates(run, "NIFTY 50", req)).toEqual([]);
  const marks = drawings(run, req);
  expect(marks).toContainEqual(
    expect.objectContaining({
      shape: "rectangle",
      text: "Demand zone",
      direction: "bullish",
    }),
  );
  expect(
    marks.some((m) => m.shape === "path" || m.shape.startsWith("arrow_")),
  ).toBe(false);
  expect(
    marks.flatMap((m) => m.points).every((p) => p.time <= tape.at(-1)!.time),
  ).toBe(true);

  run.signals.push({
    strategy: "Big Bar",
    version: "1",
    side: 1,
    confirmed: at(16),
    detected: at(16),
    entry: 109,
    stop: 100,
    target: 127,
  });
  const signalMarks = drawings(run, { ...req, layers: ["bigbar"] });
  expect(signalMarks).toContainEqual(
    expect.objectContaining({
      shape: "arrow_up",
      text: "Big Bar Long",
      points: [{ time: tape.at(-1)!.time, price: 109 }],
    }),
  );
  expect(
    signalMarks
      .flatMap((m) => m.points)
      .every((p) => p.time <= tape.at(-1)!.time),
  ).toBe(true);
});

it("does not display unverified OHLC or an unsettled closing bar as live data", () => {
  const view = {
    symbol: "NIFTY",
    resolution: "5",
    from: open,
    to: at(1),
    last: open,
    prices: [100, 102, 98, 101],
    ohlcVerified: true,
  };
  expect(liveKeys(view, at(1) + 1).candle).toBeUndefined();
  expect(liveKeys(view, at(1) + 2).candle?.close).toBe(101);
  expect(liveKeys({ ...view, ohlcVerified: false }, at(1) + 2).feed).toBe(
    "Waiting",
  );
  expect(
    liveKeys({ ...view, ohlcVerified: false }, at(1) + 2).candle,
  ).toBeUndefined();
});
