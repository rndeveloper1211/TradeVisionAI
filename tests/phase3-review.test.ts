import { describe, expect, it } from "vitest";
import { evaluate } from "../src/shared/research/engine";
import { ResearchStream } from "../src/shared/research/intelligence";
import { defaults } from "../src/shared/research/config";
import { noVolume } from "../src/shared/research/model";
import { readReplay } from "../src/shared/research/replay";
import type { Candle } from "../src/shared/chart-strategies";

const open = Date.parse("2025-01-02T09:15:00+05:30") / 1000;
const p = {
  ...defaults,
  primary: 1 as const,
  higher: 3 as const,
  atr: 3,
  pivot: 1,
  bandPeriod: 5,
  bandHistory: 5,
  compressionBars: 3,
  percentile: 0.5,
  end: "15:30",
};
// Deterministic synthetic tapes: not historical data or trading results.
function rows(seed: number): Candle[] {
  let v = 1000,
    x = seed;
  const rand = () =>
    (x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296;
  return Array.from({ length: 750 }, (_, i) => {
    const o = v;
    v += (rand() - 0.5) * 4;
    const hi = Math.max(o, v) + rand() * 1.5;
    const lo = Math.min(o, v) - rand() * 1.5;
    return {
      time: (i < 375 ? open - 86400 : open) + (i % 375) * 60,
      open: o,
      high: hi,
      low: lo,
      close: v,
      volume: 100,
    };
  });
}
const cases = [
  {
    strategy: "Liquidity Sweep + CHoCH",
    seed: 1,
    bar: 342,
    kind: "SWEEP_REVERSAL",
  },
  {
    strategy: "Opening Range Fake Breakout",
    seed: 2,
    bar: 141,
    kind: "SWEEP_REVERSAL",
  },
  {
    strategy: "Volatility Compression Breakout",
    seed: 10,
    bar: 329,
    kind: "CONTINUATION",
  },
] as const;
for (const { strategy, seed, bar, kind } of cases) {
  describe(strategy, () => {
    function setup() {
      const asOf = open + bar * 60,
        tape = rows(seed);
      const prefix = tape.filter((b) => b.time < asOf);
      const run = evaluate(prefix, asOf, p, [strategy]);
      const signal = run.signals.find((s) => s.confirmed === asOf)!;
      expect(signal).toBeDefined();
      return { asOf, tape, prefix, run, signal };
    }
    it("origin evidence reaches the actual adapter and eligible decision", () => {
      const { asOf, prefix, run, signal } = setup();
      const e = signal.breakout!;
      expect(e.kind).toBe(kind);
      expect(e.breakoutCloseSec).toBe(
        kind === "CONTINUATION" ? asOf : signal.detected,
      );
      expect(e.level.knownSec).toBeLessThan(e.breakoutCloseSec);
      if (strategy === "Opening Range Fake Breakout") {
        expect(e.level.knownSec).toBe(open + p.openingMinutes * 60);
        const opening = prefix.filter(
          (b) => b.time >= open && b.time < e.level.knownSec,
        );
        expect(e.level.price).toBe(
          signal.side === 1
            ? Math.min(...opening.map((b) => b.low))
            : Math.max(...opening.map((b) => b.high)),
        );
      }
      const stream = new ResearchStream();
      const report = { index: "NIFTY 50" as const, asOf, run, minutes: prefix };
      const result = stream.review(report, p)!;
      expect(result.selection.decision).toBe("SELECT");
      expect(result.selection.selected?.breakout?.status).toBe("PASS");
      expect(result.selection.selected?.signal.breakout).toEqual(e);
      expect(result.selection.selected?.signal).not.toHaveProperty("execution");
      expect(stream.review(report, p)).toBe(result);
    });
    it("rejects missing evidence and tampered known time, price, kind or confirmation", () => {
      const { asOf, prefix, run, signal } = setup();
      const e = signal.breakout!;
      const variants = [
        undefined,
        { ...e, level: { ...e.level, price: e.level.price + 0.01 } },
        { ...e, level: { ...e.level, knownSec: e.level.knownSec - 60 } },
        { ...e, level: { ...e.level, knownSec: asOf + 60 } },
        { ...e, breakoutCloseSec: e.breakoutCloseSec - 60 },
        {
          ...e,
          kind:
            e.kind === "CONTINUATION"
              ? ("SWEEP_REVERSAL" as const)
              : ("CONTINUATION" as const),
        },
        { ...e, requireRetest: !e.requireRetest },
      ];
      for (const breakout of variants) {
        const bad = {
          ...run,
          signals: run.signals.map((s) =>
            s === signal ? { ...s, breakout } : s,
          ),
        };
        const result = new ResearchStream().review(
          { index: "NIFTY 50", asOf, run: bad, minutes: prefix },
          p,
        )!;
        expect(result.selection.decision).toBe("NO_TRADE");
        expect(result.selection.candidates[0]?.reasons).toContain(
          breakout
            ? "BREAKOUT_EVIDENCE_MISMATCH"
            : "VERIFIED_BREAKOUT_CONTEXT_REQUIRED",
        );
      }
    });
    it("later prices cannot change the original reference or its evidence", () => {
      const { asOf, tape, prefix, run, signal } = setup();
      const future = tape.map((b) =>
        b.time < asOf
          ? b
          : {
              ...b,
              open: b.open + 500,
              high: b.high + 500,
              low: b.low + 500,
              close: b.close + 500,
              volume: 1,
            },
      );
      const longer = evaluate(future, open + 22500, p, [strategy]);
      const later = longer.signals.find((s) => s.confirmed === asOf)!;
      expect({ ...later, execution: undefined }).toEqual({
        ...signal,
        execution: undefined,
      });
      const a = new ResearchStream().review(
        { index: "NIFTY 50", asOf, run, minutes: prefix },
        p,
      )!;
      const b = new ResearchStream().review(
        { index: "NIFTY 50", asOf, run, minutes: future },
        p,
      )!;
      expect(b).toEqual(a);
    });
    it("rejects an invented opposing level injected into verified origin evidence", () => {
      const { asOf, prefix, run, signal } = setup();
      const breakout = signal.breakout!;
      const altered = {
        ...run,
        signals: run.signals.map((s) =>
          s === signal
            ? {
                ...s,
                breakout: {
                  ...breakout,
                  opposingLevels: [
                    {
                      price: signal.entry + signal.side * 0.01,
                      knownSec: breakout.level.knownSec,
                    },
                  ],
                },
              }
            : s,
        ),
      };
      const result = new ResearchStream().review(
        { index: "NIFTY 50", asOf, run: altered, minutes: prefix },
        p,
      )!;
      expect(result.selection.decision).toBe("NO_TRADE");
      expect(result.selection.candidates[0]?.reasons).toContain(
        "BREAKOUT_EVIDENCE_MISMATCH",
      );
    });
  });
}

it("compression evidence does not override legitimate regime rejection", () => {
  const asOf = open + 24 * 60,
    prefix = rows(1).filter((b) => b.time < asOf);
  const run = evaluate(prefix, asOf, p, ["Volatility Compression Breakout"]);
  const result = new ResearchStream().review(
    { index: "NIFTY 50", asOf, run, minutes: prefix },
    p,
  )!;
  const c = result.selection.candidates[0]!;
  expect(c.signal.breakout).toBeDefined();
  expect(c.reasons).toContain("REGIME_NOT_SUITABLE");
  expect(c.reasons).not.toContain("VERIFIED_BREAKOUT_CONTEXT_REQUIRED");
  expect(result.selection.decision).toBe("NO_TRADE");
});
it("CSV numeric volume alone cannot produce either raw VWAP strategy", () => {
  const asOf = open + 120 * 60;
  const tape = rows(3).filter((b) => b.time < asOf);
  const csv = [
    "time,open,high,low,close,volume",
    ...tape.map((b) =>
      [b.time, b.open, b.high, b.low, b.close, b.volume].join(","),
    ),
  ].join("\n");
  const parsed = readReplay(csv, asOf);
  const strategies = ["VWAP Trend Pullback", "VWAP Mean Reversion"];
  const run = evaluate(parsed, asOf, p, strategies);
  expect(run.signals).toEqual([]);
  expect(run.status.map((s) => s.reason)).toEqual([noVolume, noVolume]);
  expect(run.today.at(-1)?.vwap).toBeNaN();
  const review = new ResearchStream().review(
    { index: "NIFTY 50", asOf, run, minutes: parsed },
    p,
  )!;
  for (const n of strategies)
    expect(
      review.selection.eligibility.find((s) => s.strategy === n)?.reasons,
    ).toContain("RELIABLE_VOLUME_UNAVAILABLE");
  // The low-level mathematically valid path remains available only on explicit
  // same-instrument reliability assertion by a trusted upstream adapter.
  const trusted = evaluate(parsed, asOf, p, strategies, 1, undefined, {
    instrumentId: "NIFTY 50",
    reliableVolumeInstrumentId: "NIFTY 50",
  });
  expect(Number.isFinite(trusted.today.at(-1)?.vwap)).toBe(true);
  const missing = parsed.map((b, i) =>
    i === parsed.length - 2 ? { ...b, volume: undefined } : b,
  );
  expect(
    evaluate(missing, asOf, p, strategies, 1, undefined, {
      instrumentId: "NIFTY 50",
      reliableVolumeInstrumentId: "NIFTY 50",
    }).today.at(-1)?.vwap,
  ).toBeNaN();
});
