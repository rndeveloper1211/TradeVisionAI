import { describe, expect, it } from "vitest";
import type { Candle } from "../src/shared/chart-strategies";
import {
  buildAutoFibMarks,
  calcPdhPdlFib,
  fibConfluenceLabel,
  runAutoFibStrategy,
} from "../src/shared/research/auto-fib";
import { dateOpen } from "../src/shared/research/toolbar-backtest";
import { flashMarks } from "../src/main/browser/flash";

const PREV = dateOpen("2026-12-14");
const DAY = dateOpen("2026-12-15");
const STEP = 300;

function prevSession(low = 25800, high = 26000): Candle[] {
  return Array.from({ length: 75 }, (_, i) => {
    const time = PREV + i * STEP;
    if (i === 10) return { time, open: low + 20, high: low + 40, low, close: low + 30 };
    if (i === 50) return { time, open: high - 20, high, low: high - 40, close: high - 10 };
    return { time, open: 25900, high: 25920, low: 25880, close: 25905 };
  });
}

describe("Auto PDH–PDL Fibonacci", () => {
  it("computes only key levels accurately and marks dynamic extensions only when broken", () => {
    const today: Candle[] = [
      { time: DAY, open: 25900, high: 25950, low: 25850, close: 25920 },
    ];
    const fib = calcPdhPdlFib([...prevSession(25800, 26000), ...today], DAY)!;
    expect(fib.pdl).toBe(25800);
    expect(fib.pdh).toBe(26000);
    expect(fib.range).toBe(200);
    expect(fib.l382).toBeCloseTo(25876.4);
    expect(fib.l500).toBeCloseTo(25900);
    expect(fib.l618).toBeCloseTo(25923.6);
    expect(fib.l786).toBeCloseTo(25957.2);
    expect(fib.extUp).toBeCloseTo(26123.6);
    expect(fib.extDown).toBeCloseTo(25676.4);
    expect(fib.brokeHigh).toBe(false);
    expect(fib.brokeLow).toBe(false);

    expect(fibConfluenceLabel(25998, fib)).toBe("Fib 1.0 (PDH)");
    expect(fibConfluenceLabel(25912, fib)).toBe("Fib GZ 0.5–0.618");
    expect(fibConfluenceLabel(25802, fib)).toBe("Fib 0.0 (PDL)");
  });

  it("emits PDH Reversal SELL on bearish rejection wick and hides unused 0.236 / 2.618 levels", () => {
    const bars: Candle[] = [
      ...prevSession(25800, 26000),
      { time: DAY, open: 25950, high: 25980, low: 25940, close: 25975 },
      // 09:20 IST bearish wick rejection right at PDH 26000
      { time: DAY + STEP, open: 25985, high: 26010, low: 25965, close: 25970 },
      // Follow-through below min 1.5R target (~25901)
      { time: DAY + 2 * STEP, open: 25970, high: 25972, low: 25895, close: 25900 },
    ];
    const res = runAutoFibStrategy(bars, DAY, STEP);
    expect(res.signals).toHaveLength(1);
    const sig = res.signals[0]!;
    expect(sig.kind).toBe("PDH Reversal");
    expect(sig.side).toBe(-1);
    expect(sig.outcome).toBe("target");
    expect(sig.points!).toBeGreaterThan(0);

    const marks = buildAutoFibMarks(bars, res, DAY, DAY + 2 * STEP, STEP);
    const texts = marks.map((m) => m.text);
    expect(texts.some((t) => t.includes("0.236"))).toBe(false);
    expect(texts.some((t) => t.includes("2.618"))).toBe(false);
    expect(texts.some((t) => t.includes("Fib Golden Zone"))).toBe(true);
    expect(texts.some((t) => t.includes("1.618"))).toBe(true); // brokeHigh=true (high 26010)
    expect(texts.some((t) => t.includes("-0.618"))).toBe(false);
  });

  it("emits Fib Breakout BUY on strong close above PDH targeting 1.618", () => {
    const bars: Candle[] = [
      ...prevSession(25800, 26000),
      { time: DAY, open: 25960, high: 25995, low: 25955, close: 25990 },
      // Strong bullish breakout bar closing cleanly above 26000 (body 40, span 46 = 87%)
      { time: DAY + STEP, open: 25985, high: 26028, low: 25982, close: 26025 },
      { time: DAY + 2 * STEP, open: 26025, high: 26140, low: 26022, close: 26130 },
    ];
    const res = runAutoFibStrategy(bars, DAY, STEP);
    expect(res.signals.some((s) => s.kind === "Fib Breakout" && s.side === 1)).toBe(true);
    const sig = res.signals.find((s) => s.kind === "Fib Breakout")!;
    expect(sig.target).toBeCloseTo(26123.6);
    expect(sig.outcome).toBe("target");
  });

  it("integrates cleanly into Flash marks when autoFib is enabled", () => {
    const bars: Candle[] = [
      ...prevSession(25800, 26000),
      { time: DAY, open: 25950, high: 25980, low: 25940, close: 25970 },
      { time: DAY + STEP, open: 25970, high: 25990, low: 25960, close: 25985 },
    ];
    const plan = flashMarks(
      {
        view: {
          symbol: "NIFTY",
          resolution: "5",
          from: DAY,
          to: DAY + 22500,
        },
        description: "NIFTY 50",
        rows: bars.map((b) => [b.time, b.open, b.high, b.low, b.close]),
      },
      DAY + 22502,
      8,
      ["orb"],
      true,
      { autoFib: true },
    );
    expect(plan.insight.autoFib?.fib).toMatchObject({ pdh: 26000, pdl: 25800 });
    expect(plan.marks.some((m) => m.text.includes("Fib Golden Zone"))).toBe(true);
  });
});
