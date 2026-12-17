import { it, expect } from "vitest";
import { evaluate, modules } from "../src/shared/research/engine";
import { defaults, type Settings } from "../src/shared/research/config";
import type { Candle } from "../src/shared/chart-strategies";
const start = Date.parse("2025-01-02T09:15:00+05:30") / 1000;
const params: Settings = {
  ...defaults,
  primary: 1,
  confirmation: 1,
  pivot: 1,
  end: "15:20",
};
function tape(id: number, side: number) {
  const bar = (i: number, o = 100, h = 101, l = 99, c = 100): Candle => ({
    time: start + i * 60,
    open: o,
    high: h,
    low: l,
    close: c,
    volume: 10,
  });
  const bars = Array.from({ length: 150 }, (_, i) => bar(i));
  if (id === 0 || id === 2) {
    bars.push(
      bar(150, 100, 103, 100, 102),
      bar(151, 102, 102, 101, 101.5),
      bar(152, 101.5, 103, 101.4, 102.5),
    );
    if (id === 2)
      bars.unshift(...Array.from({ length: 375 }, (_, i) => bar(i - 1440)));
  } else if (id === 4 || id === 1) {
    bars.push(bar(150, 100, 104, 100, 104));
    if (id === 4) bars.push(bar(151, 104, 106, 103, 105));
  } else if (id === 7) {
    bars.push(
      bar(150, 100, 102, 100, 101),
      bar(151, 100, 102, 100, 101.5),
      bar(152, 101.5, 104, 101, 103),
    );
  } else if (id === 8) {
    bars[140] = bar(140, 100, 102, 99, 100);
    bars[148] = bar(148, 101, 101, 98, 99);
    bars[149] = bar(149, 100, 101, 99, 100.5);
    bars.push(
      bar(150, 100, 105, 99, 105),
      bar(151, 105, 107, 103, 106),
      bar(152, 105, 106, 102, 104),
      bar(153, 104, 107, 104, 106),
    );
  } else {
    for (let i = 0; i < 150; i++)
      bars[i] = bar(i, 100, 110, 90, i % 2 ? 109 : 91);
    bars.push(bar(150, 92, 92, 91, 91), bar(151, 92, 95, 92, 94.3));
  }
  return side === 1
    ? bars
    : bars.map((b) => ({
        ...b,
        open: 200 - b.open,
        high: 200 - b.low,
        low: 200 - b.high,
        close: 200 - b.close,
      }));
}
const tests = [0, 1, 2, 4, 7, 8, 9].flatMap((id) =>
  [1, -1].map((side) => ({ id, side, name: modules[id]!.name })),
);
it.each(tests)(
  "$name · $side confirms on a completed prefix and remains stable",
  ({ id, side, name }) => {
    const bars = tape(id, side),
      last = bars.at(-1)!,
      asOf = last.time + 60;
    const source = {
      instrumentId: "fixture",
      reliableVolumeInstrumentId: "fixture",
    };
    const p = id === 9 ? { ...params, buffer: 0.01 } : params;
    const scan = (rows: Candle[], t: number) =>
      evaluate(rows, t, p, [name], 1, undefined, source);
    const run = scan(bars, asOf),
      s = run.signals.at(-1);
    expect(s).toMatchObject({
      side,
      confirmed: asOf,
      strategy: name,
      version: "1.1.0",
    });
    expect(s?.execution).toBeUndefined();
    expect(s!.audit!.rewardRisk).toBeGreaterThanOrEqual(1.5);
    expect(
      scan(bars.slice(0, -1), asOf - 60).signals.some(
        (x) => x.detected === s!.detected,
      ),
    ).toBe(false);
    const future = {
      ...last,
      time: asOf,
      open: last.close,
      high: 199,
      low: 1,
      close: 150,
    };
    expect(
      scan(
        [...bars, { ...future, low: NaN }, { ...future, time: asOf + 60 }],
        asOf,
      ),
    ).toEqual(run);
    const later = scan([...bars, future], asOf + 60).signals.find(
      (x) => x.confirmed === asOf,
    )!;
    expect({ ...later, execution: undefined }).toEqual({
      ...s,
      execution: undefined,
    });
    expect(
      evaluate(bars, asOf, p, undefined, 1, undefined, source).signals.filter(
        (x) => x.strategy === name,
      ),
    ).toEqual(run.signals);
    if (id === 8) {
      expect(s?.audit?.lowerCloseSec).toBe(asOf);
      expect(s?.audit?.higherCloseSec).toBeLessThanOrEqual(asOf);
    }
    if (id === 7 || id === 9) {
      for (const reliableVolumeInstrumentId of [undefined, "other-contract"]) {
        const unavailable = evaluate(bars, asOf, p, [name], 1, undefined, {
          ...source,
          reliableVolumeInstrumentId,
        });
        expect(unavailable.signals).toHaveLength(0);
        expect(unavailable.status[0]!.reason).toMatch(/volume/i);
      }
    }
  },
);
it("expires a breakout after the retest window and rejects an excessive Big Bar extension", () => {
  const bars = tape(0, 1);
  expect(
    evaluate(bars, bars.at(-1)!.time + 60, { ...params, retestWait: 1 }, [
      modules[0]!.name,
    ]).signals,
  ).toHaveLength(0);
  const big = tape(4, 1);
  expect(
    evaluate(big, big.at(-1)!.time + 60, { ...params, maxExtension: 0.1 }, [
      modules[4]!.name,
    ]).signals,
  ).toHaveLength(0);
});
