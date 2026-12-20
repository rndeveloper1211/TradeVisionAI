import { expect, it } from "vitest";
import {
  analyzeOpeningRange,
  type Bar,
} from "../src/main/browser/five-minute-patterns";
import { flashMarks } from "../src/main/browser/flash";
import type { OrbCheck } from "../src/main/browser/orb-reversals";
import { backtestPlan } from "../src/main/browser/toolbar-backtest";
import { dateOpen, orbReversal } from "../src/shared/research/toolbar-backtest";

const date = "2025-01-02";
const start = dateOpen(date);
type Prices = [number, number, number, number];
const middle: Prices = [110, 112, 108, 110];
const wick: Prices = [102, 105, 99, 104];
function tape(...candles: Prices[]): Bar[] {
  const first: Prices[] = [[110, 120, 100, 110], middle, middle];
  return [...first, ...candles].map(([open, high, low, close], i) => ({
    time: start + i * 300,
    open,
    high,
    low,
    close,
  }));
}
const end = start + 22500;
const signals = (bars: Bar[], now = end) =>
  analyzeOpeningRange(bars, now)?.reversals ?? [];

const breakUp: Prices = [119, 123, 117, 122];
const retest: Prices = [122, 125, 120, 124];
function check(bars: Bar[], now = end) {
  const attempts: OrbCheck[] = [];
  const range = analyzeOpeningRange(bars, now, attempts);
  return { attempts, range };
}

it("waits for a closed 5m retest and handles both directions", () => {
  const bars = tape(breakUp, retest);
  expect(check(bars, start + 1499).attempts[0]).toMatchObject({
    status: "pending",
    from: start + 900,
    low: 119,
    high: 121,
  });
  expect(check(bars, start + 1500).attempts[0]).toMatchObject({
    status: "confirmed",
    to: start + 1200,
    side: 1,
    trade: { entry: 124, stop: 118.8, target: 131.8 },
  });
  expect(
    check(tape([101, 103, 97, 98], [98, 100, 95, 96])).attempts[0],
  ).toMatchObject({
    status: "confirmed",
    side: -1,
    trade: { entry: 96, stop: 101.2, target: 88.2 },
  });
});

it("requires follow-through beyond the first wick, and a fresh crossing after a settled breakout", () => {
  const momentum: Prices = [122, 127, 122, 126];
  const bars = tape(
    breakUp,
    momentum,
    [126, 136, 125, 133],
    middle,
    [101, 103, 97, 98],
    [98, 98, 93, 94],
  );
  expect(check(bars, start + 1499).attempts[0]?.trade).toBeUndefined();
  expect(
    check(bars).attempts.map((a) => [a.side, a.trade?.pattern, a.trade?.entry]),
  ).toEqual([
    [1, "Momentum", 126],
    [-1, "Momentum", 94],
  ]);
  const noProgress = check(tape([119, 127, 118, 122], momentum));
  expect(noProgress.attempts[0]?.status).toBe("pending");
  expect(
    check(tape(breakUp, [122, 134, 122, 134])).attempts[0]?.trade,
  ).toBeUndefined();
  expect(
    check(tape(breakUp, momentum, momentum, momentum)).attempts,
  ).toHaveLength(1);
});

it("only accepts a strong reclaim on the next candle after a failed move", () => {
  const fail: Prices = [122, 123, 119, 119.5];
  const strong: Prices = [119.5, 120, 114, 115];
  expect(
    check(tape(breakUp, fail, strong)).range?.reversals?.[0],
  ).toMatchObject({
    pattern: "Zone reclaim",
    side: -1,
    entry: 115,
    stop: 121.2,
    target: 105.7,
  });
  expect(
    check(tape(breakUp, fail, [117, 120, 115, 116])).range?.reversals,
  ).toBeUndefined();
  expect(
    check(tape(breakUp, fail, [119.5, 120, 119, 119.5], strong)).range
      ?.reversals,
  ).toBeUndefined();
  expect(signals(tape(breakUp, fail, strong))).toEqual([]);
});

it("retains both moves in the Dec 15 chart even with all Flash layers at 60% zoom", () => {
  // Replay the opening selloff and midday retest. Compress the intervening
  // consolidation to flat bars, preserving actual candle starts and prices.
  const open = dateOpen("2026-12-15");
  const data: Prices[] = [
    [26017.2, 26027.7, 25974.05, 26005.15],
    [26005.4, 26050.2, 25978.65, 25984],
    [25985.45, 25989.25, 25948.45, 25950.45],
    [25952, 25953, 25923.7, 25938.95],
    [25940.65, 25940.9, 25905.5, 25931.75],
    [25931.95, 25931.95, 25892.05, 25905.95],
    [25906.3, 25912, 25881.05, 25886.55],
    [25887.2, 25890.9, 25822, 25822.85],
    ...Array<Prices>(30).fill([25899, 25903, 25895, 25899]),
    [25900.25, 25952.55, 25892.55, 25931.1],
    [25932.9, 25971.4, 25921.8, 25965.5],
    [25967.15, 25968.9, 25945.2, 25950.85],
    [25951.8, 25952, 25923.15, 25934.55],
    [25937.15, 25952.5, 25932.3, 25950.2],
    [25951.5, 25962.8, 25945.2, 25946.5],
    [25949.5, 25951.7, 25931.7, 25936.8],
    [25938.75, 25946.95, 25929.15, 25944.7],
    [25947.1, 25954.05, 25937.1, 25948.5],
    [25949.6, 25981, 25946.8, 25980.35],
    [25980.9, 25998.75, 25980.55, 25995.4],
    [25996.45, 26001, 25986.7, 25992.1],
  ];
  const snapshot = {
    view: { symbol: "NIFTY", resolution: "5", from: open, to: open + 49 * 300 },
    description: "NIFTY 50",
    rows: data.map((row, i) => [open + i * 300, ...row]),
  };
  const render = (n: number, clean = true) =>
    flashMarks(snapshot, open + n * 300 + 2, 8, undefined, true, clean, {
      confirmOrb: true,
      zoom: 0.6,
    });
  const orb = (n: number, clean = true) =>
    render(n, clean).insight.picks.filter((p) =>
      p.strategy.startsWith("15m ORB"),
    );
  expect(orb(5)).toHaveLength(0);
  expect(orb(47)).toHaveLength(1);
  const picks = orb(50);
  expect(picks).toHaveLength(2);
  expect(picks[0]).toMatchObject({
    confirmed: open + 6 * 300,
    side: -1,
    entry: 25905.95,
    outcome: "target",
  });
  expect(picks[1]).toMatchObject({
    confirmed: open + 48 * 300,
    side: 1,
    entry: 25980.35,
  });
  expect(orb(50, false)).toEqual(picks);
  const marks = render(50).marks;
  expect(marks.find((m) => m.text.includes("MOM SHORT"))?.points[0]?.time).toBe(
    open + 5 * 300,
  );
  expect(
    marks.find((m) => m.text.includes("RECLAIM LONG"))?.points[0]?.time,
  ).toBe(open + 47 * 300);
});

it("rejects a multi-bar trap, protecting the full sweep on a strong reversal", () => {
  const hold: Prices = [122, 125, 121.5, 124];
  const { attempts, range } = check(tape(breakUp, hold, [124, 124, 115, 116]));
  expect(attempts[0]).toMatchObject({ status: "failed", to: start + 1500 });
  expect(attempts[0]?.trade).toBeUndefined();
  expect(range?.reversals?.[0]).toMatchObject({
    pattern: "Failed breakout",
    side: -1,
    entry: 116,
    stop: 125.2,
    target: 102.2,
  });
  const weak = check(tape(breakUp, hold, [119, 124, 115, 118.5]));
  expect(weak.attempts[0]?.status).toBe("failed");
  expect(weak.range?.reversals).toBeUndefined();
});

it("expires after three closes, rejects gaps and rearms on a new crossing", () => {
  const away: Prices = [122, 124, 122, 123];
  const late = check(
    tape(breakUp, away, away, away, retest, middle, breakUp, retest),
  );
  expect(late.attempts.map((a) => a.status)).toEqual(["expired", "confirmed"]);
  const gap = tape(breakUp, away, retest).filter((_, i) => i !== 4);
  expect(check(gap).attempts[0]?.status).toBe("expired");
  expect(check(tape(breakUp, [122, 126, 118, 125])).attempts[0]?.status).toBe(
    "pending",
  );
  expect(check(tape(breakUp, [122, 125, 120, 122.5])).attempts[0]?.status).toBe(
    "pending",
  );
});

it("plots the amber band and failure only when known, keeping classic mode independent", () => {
  const bars = tape(breakUp, [122, 124, 118, 119]);
  const snapshot = {
    view: { symbol: "NIFTY", resolution: "5", from: start, to: end },
    description: "NIFTY 50",
    rows: bars.map((b) => [b.time, b.open, b.high, b.low, b.close]),
  };
  const render = (now: number, confirmOrb = true) =>
    flashMarks(snapshot, now, 8, ["orb"], false, true, { confirmOrb });
  const pending = render(start + 1499);
  expect(pending.insight.picks).toEqual([]);
  expect(pending.detail).toContain("ORB?");
  expect(
    pending.marks
      .find((m) => m.text === "ORB confirmation zone")
      ?.points.map((p) => p.price),
  ).toEqual([119, 121]);
  const failed = render(start + 1502);
  expect(failed.insight.picks).toEqual([]);
  expect(failed.marks.find((m) => m.text === "FAKE")?.points[0]?.time).toBe(
    start + 1200,
  );
  expect(render(start + 1502, false).insight.picks[0]?.confirmed).toBe(
    start + 1200,
  );
});

it("uses a closed rejection candle, with mirrored wick stops and 1.5R targets", () => {
  const bars = tape(wick);
  expect(signals(bars, start + 1199)).toEqual([]);
  const long = signals(bars, start + 1200);
  expect(long).toEqual([
    {
      pattern: "Wick rejection",
      time: start + 900,
      side: 1,
      entry: 104,
      stop: 98.8,
      target: 111.8,
    },
  ]);
  expect(signals(tape([118, 121, 115, 116]))).toEqual([
    {
      ...long[0],
      side: -1,
      entry: 116,
      stop: 121.2,
      target: 108.2,
    },
  ]);
  expect(signals(tape(wick, [104, 112, 98, 110]))).toEqual(long);
});

it("keeps the first breakout and detects the later failure on an independent close", () => {
  const bars = tape([110, 111, 98, 99], [99, 104, 97, 103]);
  expect(analyzeOpeningRange(bars, end)?.breakout?.direction).toBe("bearish");
  expect(signals(bars, start + 1499)).toEqual([]);
  expect(signals(bars)).toEqual([
    {
      pattern: "Failed breakout",
      time: start + 1200,
      side: 1,
      entry: 103,
      stop: 96.8,
      target: 112.3,
    },
  ]);
});

it("requires a two-bar reclaim to clear the test candle, protecting both lows", () => {
  const prior: Prices = [102, 103, 98, 101];
  expect(signals(tape(prior, [101, 104, 100, 103]))).toEqual([]);
  expect(signals(tape(prior, [101, 104, 100, 104]))[0]).toMatchObject({
    pattern: "Two-bar reclaim",
    side: 1,
    stop: 97.8,
    entry: 104,
  });
});

it("skips weak bodies, two-sided sweeps, no headroom, missing data and the closing bar", () => {
  for (const row of [
    [103.5, 104, 99, 104],
    [102, 121, 99, 104],
    [103, 109, 99, 109],
    [105, 108, 102, 107],
    [101, 105, 89, 104],
  ] as Prices[])
    expect(signals(tape(row))).toEqual([]);
  expect(signals(tape(middle, wick).filter((_, i) => i !== 3))).toEqual([]);
  expect(signals(tape(...Array<Prices>(71).fill(middle), wick))).toEqual([]);
});

it("does not repeat after a stop until a close back at the midpoint", () => {
  const stop: Prices = [104, 106, 98, 105];
  const rows = tape(wick, stop, wick, middle, wick);
  expect(signals(rows).map((r) => r.time)).toEqual([start + 900, start + 2100]);
});

it.each([1, 5])(
  "matches Flash and backtest on %im data, with a separate reversal row",
  (minutes) => {
    const source = tape(
      wick,
      [104, 113, 103, 112],
      ...Array<Prices>(12).fill(middle),
      breakUp,
      retest,
      ...Array<Prices>(56).fill(middle),
    );
    const bars =
      minutes === 5
        ? source
        : source.flatMap((b) =>
            Array.from({ length: 5 }, (_, i) =>
              i === 0
                ? b
                : {
                    time: b.time + i * 60,
                    open: b.close,
                    high: b.close,
                    low: b.close,
                    close: b.close,
                  },
            ),
          );
    const view = {
      symbol: "NIFTY",
      resolution: String(minutes),
      from: start,
      to: end,
    };
    const series = {
      view,
      symbol: "NIFTY",
      description: "NIFTY 50",
      bars,
      reference: bars,
      asOf: end + 2,
      tab: "tab",
      minutes: undefined,
      comparison: undefined,
      developing: undefined,
      legend: undefined,
    };
    const { report, marks } = backtestPlan(
      {
        type: "chartBacktest",
        from: date,
        to: date,
        layers: ["orb"],
        tab: "tab",
        draw: true,
      },
      series,
    );
    expect(report.stats.map((s) => [s.strategy, s.setups])).toEqual([
      ["15m ORB", 1],
      [orbReversal, 1],
    ]);
    expect(
      marks.some((m) => m.group === "orb" && m.text.includes(orbReversal)),
    ).toBe(true);
    const snapshot = {
      view,
      description: series.description,
      rows: bars.map((b) => [b.time, b.open, b.high, b.low, b.close]),
    };
    const flash = flashMarks(snapshot, series.asOf, 8, ["orb"], false);
    expect(flash.insight.picks[0]).toMatchObject({
      strategy: orbReversal,
      confirmed: start + 1200,
      entry: 104,
      target: 111.8,
      stop: 98.8,
      outcome: "target",
    });
    const { strategy, confirmed, entry, target, stop, outcome } =
      flash.insight.picks[0]!;
    expect(report.trades[0]).toMatchObject({
      strategy,
      confirmed,
      entry,
      target,
      stop,
      outcome,
    });
    expect(flash.marks.some((m) => m.text.includes("REV Support"))).toBe(true);
    expect(
      flash.marks
        .filter((m) => m.shape === "rectangle")
        .map((m) => m.points.map((p) => p.price)),
    ).toEqual([
      [100, 101],
      [119, 120],
    ]);
    expect(flashMarks(snapshot, series.asOf, 8, [], false).marks).toEqual([]);
    const filtered = flashMarks(
      snapshot,
      series.asOf,
      8,
      ["orb"],
      false,
      true,
      { confirmOrb: true },
    );
    const replay = backtestPlan(
      {
        type: "chartBacktest",
        from: date,
        to: date,
        layers: ["orb"],
        tab: "tab",
        draw: true,
        confirmOrb: true,
        flashHistory: "chart",
      },
      series,
    );
    expect(report.trades[1]?.confirmed).toBe(start + 5400);
    const expected = {
      strategy: "15m ORB",
      confirmed: start + 5700,
      entry: 124,
      stop: 118.8,
      target: 131.8,
    };
    expect(filtered.insight.picks[1]).toMatchObject(expected);
    expect(replay.report.trades[1]).toMatchObject(expected);
    expect(
      filtered.marks.find((m) => m.text === "ORB OK")?.points[0]?.time,
    ).toBe(start + 5700 - minutes * 60);
  },
);
