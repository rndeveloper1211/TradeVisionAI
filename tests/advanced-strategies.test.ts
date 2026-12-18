import { it, expect } from "vitest";
import { evaluate, modules } from "../src/shared/research/engine";
import { defaults, type Settings } from "../src/shared/research/config";
import { ResearchStream } from "../src/shared/research/intelligence";
import type { Candle } from "../src/shared/chart-strategies";
const open = Date.parse("2025-01-02T09:15:00+05:30") / 1000;
const p: Settings = {
  ...defaults,
  primary: 1,
  higher: 15,
  confirmation: 1,
  end: "15:20",
  pivot: 1,
  bandPeriod: 3,
  bandHistory: 30,
};
const at = (i: number) => open + 60 * i;
function data(id: number, side: number) {
  const rows: Candle[] = Array.from({ length: 150 }, (_, i) => ({
    time: at(i),
    open: 100,
    high: 101,
    low: 99,
    close: 100,
  }));
  const set = (i: number, high: number, low: number, close = 100, o = 100) => {
    rows[i] = { time: at(i), open: o, high, low, close };
  };
  if (id === 5) {
    for (let i = 0; i < 143; i++) set(i, 101, 99, i % 2 ? 100.5 : 99.5);
    set(150, 104, 99, 103.5);
  } else {
    set(0, 150, 96);
    set(135, 107, 99);
    set(137, 101, 98);
    set(140, 102, 99);
    set(142, 101, 97);
    set(150, 101, 95, 100, 97);
    set(151, 104, 99, 103);
  }
  return side === 1
    ? rows
    : rows.map((b) => ({
        ...b,
        open: 200 - b.open,
        high: 200 - b.low,
        low: 200 - b.high,
        close: 200 - b.close,
      }));
}
const cases = [3, 5, 6].flatMap((id) =>
  [1, -1].map((side) => ({ id, side, name: modules[id]!.name })),
);
it.each(cases)(
  "carries verified $name evidence for side $side through ResearchStream",
  ({ id, side, name }) => {
    const rows = data(id, side),
      asOf = at(rows.length);
    const run = evaluate(rows, asOf, p, [name]);
    expect(run.signals.at(-1)).toMatchObject({ side, confirmed: asOf });
    const review = new ResearchStream().review(
      { index: "NIFTY 50", run, asOf },
      p,
    )!;
    expect(review.dataQuality.status).toBe("READY");
    const x = review.selection.candidates[0]!;
    expect(x.reasons).not.toContain("VERIFIED_BREAKOUT_CONTEXT_REQUIRED");
    expect(x.reasons).not.toContain("BREAKOUT_EVIDENCE_MISMATCH");
    expect(x.signal.breakout).toMatchObject({
      kind: id === 5 ? "CONTINUATION" : "SWEEP_REVERSAL",
      breakoutCloseSec: at(151),
      level: {
        price: side === 1 ? (id === 5 ? 101 : 96) : id === 5 ? 99 : 104,
      },
    });
    expect(x.breakout).not.toBeNull();
    expect(x.signal.breakout!.level.knownSec).toBe(id === 5 ? at(150) : at(15));
    expect(x.signal).not.toHaveProperty("execution");
    const original = run.signals.at(-1)!;
    const evidence = original.breakout!;
    for (const changed of [
      undefined,
      {
        ...evidence,
        level: { ...evidence.level, price: evidence.level.price + 0.01 },
      },
      { ...evidence, level: { ...evidence.level, knownSec: asOf + 60 } },
      { ...evidence, breakoutCloseSec: evidence.breakoutCloseSec - 60 },
    ]) {
      const bad = { ...run, signals: [{ ...original, breakout: changed }] };
      const rejected = new ResearchStream().review(
        { index: "NIFTY 50", run: bad, asOf },
        p,
      )!;
      expect(rejected.selection.decision).toBe("NO_TRADE");
      expect(rejected.selection.candidates[0]!.reasons).toContain(
        changed
          ? "BREAKOUT_EVIDENCE_MISMATCH"
          : "VERIFIED_BREAKOUT_CONTEXT_REQUIRED",
      );
    }
    const next = {
      time: asOf,
      open: original.entry,
      high: 190,
      low: 5,
      close: 100,
    };
    expect(
      evaluate(
        [...rows, { ...next, high: NaN }, { ...next, time: asOf + 60 }],
        asOf,
        p,
        [name],
      ),
    ).toEqual(run);
    const later = evaluate([...rows, next], asOf + 60, p, [name]).signals.find(
      (s) => s.confirmed === asOf,
    )!;
    expect({ ...later, execution: undefined }).toEqual({
      ...original,
      execution: undefined,
    });
    expect(original.audit?.rewardRisk).toBeGreaterThanOrEqual(1.5);
  },
);
it.each([1, -1])(
  "selects an eligible compression setup under default market controls (%i)",
  (side) => {
    const rows = data(5, side).map((b, i) =>
      i < 105 ? { ...b, high: 102, low: 98 } : b,
    );
    const asOf = at(rows.length),
      name = modules[5]!.name;
    const run = evaluate(rows, asOf, p, [name]);
    const review = new ResearchStream().review(
      { index: "NIFTY 50", asOf, run },
      p,
    )!;
    expect(review.selection.candidates[0]?.reasons).toEqual([]);
    expect(review.selection.selected).toMatchObject({ strategy: name, side });
  },
);
it("refuses a changed instrument or strategy configuration", () => {
  const rows = data(5, 1),
    asOf = at(rows.length);
  const run = evaluate(rows, asOf, p, undefined, 1, undefined, {
    instrumentId: "NIFTY 50",
  });
  const s = new ResearchStream();
  expect(() => s.review({ index: "SENSEX", run, asOf }, p)).toThrow(
    /instrument mismatch/,
  );
  expect(() =>
    s.review({ index: "NIFTY 50", run, asOf }, { ...p, atr: 20 }),
  ).toThrow(/settings mismatch/);
});
it("rejects a two-sided opening sweep even if the next bar breaks structure", () => {
  const rows = data(6, 1);
  rows[150]!.high = 151;
  expect(evaluate(rows, at(152), p, [modules[6]!.name]).signals).toHaveLength(
    0,
  );
});
it("keeps the actual confirmed swing timestamp when no opening level was swept", () => {
  const rows = data(3, 1);
  rows[0]!.low = 90;
  rows[150]!.low = 96.5;
  rows[150]!.close = 97.5;
  const signal = evaluate(rows, at(152), p, [modules[3]!.name]).signals.at(-1);
  expect(signal?.breakout?.level).toEqual({ price: 97, knownSec: at(144) });
});
it("preserves the first confirmed knowledge time of a repeated swing price", () => {
  const rows = data(3, 1);
  rows[0]!.low = 90;
  rows[130]!.low = 97;
  rows[150]!.low = 96.5;
  rows[150]!.close = 97.5;
  const signal = evaluate(rows, at(152), p, [modules[3]!.name]).signals.at(-1);
  expect(signal?.breakout?.level).toEqual({ price: 97, knownSec: at(132) });
});
