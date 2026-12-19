import { expect, it } from "vitest";
import {
  viewportPlan,
  sessionCloses,
} from "../src/main/browser/viewport-history";
import { normalizeAngelBars } from "../src/main/browser/angel-series";
import { dayOpen, type Candle } from "../src/shared/chart-strategies";
import type { ChartHistoryRequest } from "../src/shared/research/request";

const start = Date.parse("2025-01-02T09:15:00+05:30") / 1000;
const days = [0, 1, 4, 5, 6].map((d) => start + d * 86400);
const tape = days.flatMap((open, d) =>
  Array.from({ length: 75 }, (_, i) => ({
    time: open + i * 300,
    open: 100 + d * 20,
    high: 102 + d * 20,
    low: 98 + d * 20,
    close: 100 + d * 20,
  })),
);
const request: ChartHistoryRequest = {
  type: "chartHistory",
  tab: "tab",
  layers: ["levels", "orb", "fvg", "bigbar", "sweep", "scalp", "structure"],
  includeHistory: true,
};
function series(
  bars: Candle[],
  reference: Candle[],
  resolution: number,
  from: number,
  to: number,
): Parameters<typeof viewportPlan>[1] {
  return {
    bars,
    reference,
    minutes: undefined,
    developing: undefined,
    comparison: undefined,
    legend: undefined,
    description: "NIFTY",
    symbol: "NIFTY",
    view: { from, to, resolution: String(resolution) },
    asOf: days.at(-1)! + 30 * 86400,
    tab: "tab",
  };
}

it("plots every visible loaded date, not just two or the latest six days, and excludes a separately drawn latest session", () => {
  const s = series(tape, tape, 5, days[1]!, days[4]! + 22500);
  const { marks, report } = viewportPlan(request, s);
  expect(report.sessions).toBe(4);
  expect(report.first).toBe(days[1]);
  expect(report.last).toBe(days[4]);
  for (const open of days.slice(1)) {
    const b = tape.find((b) => b.time === open)!;
    expect(marks).toContainEqual(
      expect.objectContaining({
        shape: "trend_line",
        group: "orb",
        text: "ORB H",
        points: [
          { time: open, price: b.high },
          { time: open + 74 * 300, price: b.high },
        ],
      }),
    );
    expect(
      marks.some(
        (m) =>
          m.text.startsWith("History ") && dayOpen(m.points[0]!.time) === open,
      ),
    ).toBe(true);
  }
  const moved = viewportPlan(request, {
    ...s,
    view: { ...s.view, from: days[2]!, to: days[3]! + 22500 },
  });
  expect(moved.report.sessions).toBe(2);
  expect(
    moved.marks
      .flatMap((m) => m.points)
      .every((p) => [days[2], days[3]].includes(dayOpen(p.time))),
  ).toBe(true);
  const excluded = viewportPlan({ ...request, excludeOpen: days[4] }, s);
  expect(excluded.report.sessions).toBe(3);
  expect(
    excluded.marks.flatMap((m) => m.points).every((p) => p.time < days[4]!),
  ).toBe(true);
  const hidden = viewportPlan(
    { ...request, hiddenLayers: ["orb", "bigbar"] },
    s,
  );
  expect(hidden.report.sessions).toBe(4);
  expect(
    hidden.marks.some((m) => m.group === "orb" || m.group === "bigbar"),
  ).toBe(false);
  expect(hidden.marks.some((m) => m.group === "levels")).toBe(true);
});

it("skips only the incomplete or independently mismatched dates, never validates with future bars", () => {
  const missing = days[2]! + 300;
  const mismatched = days[3]! + 600;
  const chart = tape.filter((b) => b.time !== missing);
  const ref = tape.map((b) =>
    b.time === mismatched ? { ...b, high: b.high + 2 } : b,
  );
  const { marks, report } = viewportPlan(
    request,
    series(chart, ref, 5, days[0]!, days[4]! + 22500),
  );
  expect(report.sessions).toBe(3);
  expect(report.skipped).toBe(2);
  expect(
    marks
      .flatMap((m) => m.points)
      .every((p) => ![days[2], days[3]].includes(dayOpen(p.time))),
  ).toBe(true);
  expect(
    marks.some((m) => m.group === "orb" && m.points[0]?.time === days[4]),
  ).toBe(true);
  const earlier = viewportPlan(
    request,
    series(tape, tape, 5, days[0]!, days[1]! + 22500),
  );
  const later = viewportPlan(
    request,
    series(
      tape.map((b) => (b.time >= days[2]! ? { ...b, high: b.high + 500 } : b)),
      tape,
      5,
      days[0]!,
      days[1]! + 22500,
    ),
  );
  expect(earlier.marks).toEqual(later.marks);
});

it.each([30, 60])(
  "accepts a genuine shorter final %im candle only after the regular session closes",
  (minutes) => {
    const step = minutes * 60;
    const rows = Array.from({ length: Math.ceil(375 / minutes) }, (_, i) => ({
      time: start + i * step,
      open: 100,
      high: 102,
      low: 98,
      close: 100,
    }));
    expect(sessionCloses(rows, start, start + 22500, step)).toBe(true);
    const justBefore = normalizeAngelBars(
      rows,
      start,
      start + 22501,
      step,
      "viewport",
      true,
    );
    expect(justBefore).toHaveLength(rows.length - 1);
    expect(
      normalizeAngelBars(rows, start, start + 22502, step, "viewport", true),
    ).toEqual(rows.map((r) => ({ ...r, volume: undefined })));
    expect(sessionCloses(rows.slice(0, -1), start, start + 22500, step)).toBe(
      false,
    );
    expect(
      normalizeAngelBars(rows, start, start + 22502, step, "old strict"),
    ).toHaveLength(rows.length - 1);
    expect(() =>
      normalizeAngelBars(
        rows,
        start,
        start + rows.length * step + 2,
        step,
        "old strict",
      ),
    ).toThrow(/off-grid/);
  },
);

it("draws a carried 15m pivot once and stops extending it after a break", () => {
  const rows = days.slice(0, 3).flatMap((day) =>
    Array.from({ length: 25 }, (_, i) => ({
      time: day + i * 900,
      open: 100,
      high: 102,
      low: 98,
      close: 100,
    })),
  );
  rows[5]!.low = 94;
  rows[55]!.low = 92;
  rows[55]!.close = 93;
  const { marks } = viewportPlan(
    { ...request, layers: ["structure"] },
    series(rows, rows, 15, start, days[2]! + 22500),
  );
  const lines = marks.filter(
    (m) => m.shape === "trend_line" && m.points[0]!.price === 94,
  );
  expect(lines).toHaveLength(1);
  expect(lines[0]!.points[1]!.time).toBe(rows[49]!.time);
});
it("uses actual 60m verified multi-session swings and displacement zones rather than inventing lower-timeframe levels", () => {
  const step = 3600;
  const rows = days.slice(0, 3).flatMap((day) =>
    Array.from({ length: 7 }, (_, i) => ({
      time: day + i * step,
      open: 100,
      high: 102,
      low: 98,
      close: 100,
    })),
  );
  rows[5] = { ...rows[5]!, high: 106 };
  rows[10] = { ...rows[10]!, low: 94 };
  rows[14] = { ...rows[14]!, open: 101, low: 99 };
  rows[15] = { ...rows[15]!, open: 100, high: 110, low: 99, close: 109 };
  for (let i = 16; i < rows.length; i++)
    rows[i] = { ...rows[i]!, open: 105, high: 106, low: 103, close: 105 };
  const view = series(rows, rows, 60, days[2]!, days[2]! + 22500);
  const p = viewportPlan({ ...request, layers: ["structure"] }, view);
  expect(p.report.sessions).toBe(1);
  expect(p.marks).toContainEqual(
    expect.objectContaining({
      group: "structure",
      text: "Support",
      shape: "trend_line",
      points: [
        { time: days[2], price: 94 },
        { time: days[2]! + 6 * step, price: 94 },
      ],
    }),
  );
  expect(p.marks).toContainEqual(
    expect.objectContaining({
      group: "structure",
      text: "Demand zone",
      shape: "rectangle",
      points: [
        { time: days[2], price: 99 },
        { time: days[2]! + 6 * step, price: 102 },
      ],
    }),
  );
  expect(
    p.marks
      .flatMap((m) => m.points)
      .every((point) => rows.some((b) => b.time === point.time)),
  ).toBe(true);
  expect(
    viewportPlan(
      { ...request, layers: ["structure"], hiddenLayers: ["structure"] },
      view,
    ).marks,
  ).toEqual([]);
  const noHistory = viewportPlan(
    { ...request, layers: ["structure"] },
    { ...view, bars: rows.slice(14), reference: rows.slice(14) },
  );
  expect(noHistory.marks.some((m) => m.text === "Demand zone")).toBe(false);
});
