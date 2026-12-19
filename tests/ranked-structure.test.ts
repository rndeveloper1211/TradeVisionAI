import { expect, it } from "vitest";
import { aggregate } from "../src/shared/research/indicators";
import {
  matchedMinutes,
  rankedStructure,
} from "../src/shared/research/chart-structure";
import {
  viewportPlan,
  visibleMinutes,
} from "../src/main/browser/viewport-history";
import { dateOpen } from "../src/shared/research/toolbar-backtest";

const open = dateOpen("2025-01-02");
const tape = Array.from({ length: 375 }, (_, i) => ({
  time: open + i * 60,
  open: 100,
  high: 101,
  low: i === 70 ? 94 : i === 170 || i === 175 || i === 260 ? 94.1 : 99,
  close: 100,
}));

it.each([1, 5, 15])(
  "ranks the same confirmed pivot on %im, counting independent visits",
  (primary) => {
    const chart = aggregate(tape, primary);
    const matched = matchedMinutes(chart, primary, tape);
    expect(matched).toHaveLength(375);
    const zones = rankedStructure(chart, primary, matched);
    const support = zones.filter((z) => z.name === "Support");
    expect(support).toHaveLength(1);
    expect(support[0]!.label).toMatch(/Strong.*5m.*15m.*2 retests.*IND/);
    expect(support[0]!.low).toBe(94);
    expect(support[0]!.from).toBeGreaterThan(open + 70 * 60);
  },
);

it("keeps the chart source when minute data is incomplete or inconsistent", () => {
  const bars = aggregate(tape, 15);
  const plan = (minutes: typeof tape) =>
    viewportPlan(
      {
        type: "chartHistory",
        tab: "tab",
        layers: ["structure"],
        includeHistory: true,
        structureSource: "Hybrid",
      },
      {
        bars,
        reference: bars,
        description: "NIFTY",
        symbol: "NIFTY",
        tab: "tab",
        view: { resolution: "15", from: open, to: open + 22500 },
        asOf: open + 22502,
        minutes: undefined,
        developing: undefined,
        comparison: undefined,
        legend: undefined,
      },
      minutes,
    );
  expect(plan(tape).report.indSessions).toBe(1);
  expect(plan(tape.slice(1)).report.checks?.[0]).toMatchObject({
    angel: 25,
    reference: 25,
    ind: 374,
    missing: 1,
    firstMissing: "09:15",
    reason: "Missing IND minutes",
  });
  expect(
    plan(tape.map((b, i) => (i === 70 ? { ...b, low: 90 } : b))).report
      .checks?.[0],
  ).toMatchObject({ different: 1, maxDelta: 4, reason: "OHLC mismatch" });
  for (const rows of [
    tape.slice(1),
    tape.map((b, i) => (i === 70 ? { ...b, low: 90 } : b)),
  ]) {
    const result = plan(rows);
    expect(result.report.indSessions).toBe(0);
    expect(result.marks.some((m) => m.text.includes("Angel"))).toBe(true);
    expect(result.marks.some((m) => m.text.includes("IND"))).toBe(false);
  }
});

it("requests the visible dates in bounded batches and reports a failed batch without leaking errors", async () => {
  const week = 7 * 86400;
  const bars = aggregate(
    [0, 1, 2].flatMap((n) =>
      tape.map((b) => ({ ...b, time: b.time + n * week })),
    ),
    5,
  );
  const series = {
    bars,
    reference: bars,
    description: "NIFTY",
    symbol: "NIFTY",
    tab: "tab",
    view: { resolution: "5", from: open, to: open + week + 22500 },
    asOf: open + 2 * week + 22502,
    minutes: undefined,
    developing: undefined,
    comparison: undefined,
    legend: undefined,
  };
  const req: Parameters<typeof viewportPlan>[0] = {
    type: "chartHistory",
    tab: "tab",
    layers: ["structure"],
    includeHistory: true,
    structureSource: "Hybrid",
  };
  const calls: unknown[] = [];
  const data = await visibleMinutes(req, series, {
    async researchHistory(indices, now, range) {
      expect(now).toBe(series.asOf);
      calls.push(range);
      if (calls.length === 2) throw Error("429 private detail");
      return new Map([[indices[0]!, tape]]);
    },
  });
  expect(calls).toEqual(
    [open, open + week].map((from) => ({ from, to: from + 22500 })),
  );
  const { report } = viewportPlan(req, series, data.minutes, data.failures);
  expect(report.indSessions).toBe(1);
  expect(report.checks?.map((c) => c.reason)).toEqual(["Matched", "429"]);
});

it("withholds unconfirmed pivots and removes a broken level", () => {
  expect(rankedStructure(aggregate(tape.slice(0, 90), 15), 15)).toEqual([]);
  const bars = aggregate(tape, 5);
  Object.assign(bars.at(-1)!, { low: 91, close: 92 });
  expect(rankedStructure(bars, 5).some((z) => z.low === 94)).toBe(false);
});
