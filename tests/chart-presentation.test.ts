import { expect, it } from "vitest";
import {
  compactMarks,
  palette,
  toolbarSignals,
  toolbarZones,
} from "../src/main/browser/chart-presentation";
import { drawings } from "../src/main/browser/research";
import { candidates, chartSetups } from "../src/main/browser/strategy-adapter";
import { evaluate, modules, type Signal } from "../src/shared/research/engine";
import { defaults } from "../src/shared/research/config";
import type { Request } from "../src/shared/research/request";
import type { Zone } from "../src/shared/research/model";
import type { Mark } from "../src/main/browser/five-minute-patterns";

const open = Date.UTC(2026, 11, 18, 3, 45) / 1000;
const step = 300;
const at = (i: number) => open + i * step;
const bars = Array.from({ length: 20 }, (_, i) => ({
  time: at(i),
  open: 100,
  high: 108,
  low: 96,
  close: 100,
}));
const q: Request = {
  type: "research",
  mode: "Hybrid",
  follow: true,
  indices: ["NIFTY 50"],
  selected: modules.map((m) => m.name),
  settings: defaults,
  toolbar: true,
  draw: true,
  layers: ["orb", "structure", "fvg", "sweep", "bigbar", "scalp", "levels"],
};
const signal = (
  strategy: string,
  i: number,
  stop: number,
  target: number,
  side: 1 | -1 = 1,
): Signal => ({
  strategy,
  side,
  confirmed: at(i),
  detected: at(i),
  entry: 100,
  stop,
  target,
  version: "chart-1.0",
});

it("shows only the latest two distinct unresolved references without altering candidates or historical signals", () => {
  const stopped = signal("Morning Scalp", 3, 97, 120);
  const targeted = signal("15m ORB", 6, 90, 107);
  const olderActive = signal("Liquidity Sweep", 10, 90, 125);
  const latestActive = signal("Big Bar", 18, 92, 125);
  const lastShort = signal("FVG", 20, 112, 80, -1);
  const duplicate = { ...lastShort, strategy: "Duplicate setup" };
  const signals = [
    stopped,
    targeted,
    olderActive,
    latestActive,
    lastShort,
    duplicate,
  ];
  expect(toolbarSignals(signals, bars, false)).toEqual([
    latestActive,
    lastShort,
  ]);
  expect(toolbarSignals(signals, bars, true)).toEqual(signals.slice(0, 5));
  const run = evaluate(bars, at(20), defaults, q.selected, 5);
  run.signals = signals;
  const before = structuredClone(run.signals);
  const paper = candidates(run, "NIFTY 50", q);
  const active = drawings(run, q, true);
  expect(
    active.filter((m) => m.shape.startsWith("arrow_")).map((m) => m.text),
  ).toEqual(["Chart-only ref · Big Bar Long", "Chart-only ref · FVG Short"]);
  expect(
    active.filter((m) => m.shape.startsWith("arrow_")).every((m) => m.hideText),
  ).toBe(true);
  expect(active).toContainEqual(
    expect.objectContaining({
      shape: "text",
      text: "Angel One chart-only · Hybrid unverified",
    }),
  );
  expect(active).toContainEqual(
    expect.objectContaining({
      shape: "trend_line",
      color: palette.stop,
      points: [
        { time: at(17), price: 92 },
        { time: at(19), price: 92 },
      ],
    }),
  );
  const history = drawings(run, { ...q, showHistory: true }, true);
  // Distinct signals can have the same economical geometry; display never
  // removes them from the complete signal records.
  expect(history.filter((m) => m.shape.startsWith("arrow_"))).toHaveLength(5);
  expect(history).toContainEqual(
    expect.objectContaining({
      shape: "arrow_up",
      text: "Chart-only ref · Morning Scalp Long",
    }),
  );
  expect(run.signals).toEqual(before);
  expect(candidates(run, "NIFTY 50", q)).toEqual(paper);
  expect(candidates(run, "NIFTY 50", { ...q, showHistory: true })).toEqual(
    paper,
  );
});

const zone = (
  name: string,
  low: number,
  high: number,
  from: number,
  side: 1 | -1,
  state: Zone["state"] = "fresh",
): Zone => ({
  name,
  low,
  high,
  from: at(from),
  to: at(19),
  side,
  state,
});

it("limits current FVGs by proximity, avoids overlapping gaps and preserves exact active structure boundaries", () => {
  const invalid = zone("FVG", 98, 99, 6, 1, "invalidated");
  const nearest = zone("FVG", 98, 101, 7, 1, "mitigated");
  const duplicate = zone("FVG", 97, 99, 3, 1);
  const second = zone("FVG", 94, 96, 4, 1);
  const distant = zone("FVG", 80, 83, 5, 1);
  const expired = zone("Liquidity sweep", 96, 96, 9, 1, "expired");
  const sweep = zone("Liquidity sweep", 93, 93, 12, 1);
  const demand = zone("Demand zone", 89, 91, 11, 1);
  const supply = zone("Supply zone", 115, 118, 13, -1);
  const support = zone("Support", 88, 88, 12, 1);
  const resistance = zone("Resistance", 119, 119, 12, -1);
  const zones = [
    invalid,
    nearest,
    duplicate,
    second,
    distant,
    expired,
    sweep,
    demand,
    supply,
    support,
    resistance,
  ];
  const before = structuredClone(zones);
  const active = toolbarZones(zones, bars.at(-1)!, false);
  expect(active).toEqual([
    demand,
    supply,
    support,
    resistance,
    nearest,
    second,
    sweep,
  ]);
  expect(toolbarZones(zones, bars.at(-1)!, true)).toEqual(before);
  const run = evaluate(bars, at(20), defaults, q.selected, 5);
  run.zones = zones;
  const marks = drawings(run, q);
  for (const [z, color] of [
    [demand, palette.demand],
    [supply, palette.supply],
    [support, palette.support],
    [resistance, palette.resistance],
    [nearest, palette.fvg],
  ] as const) {
    expect(marks).toContainEqual(
      expect.objectContaining({
        text: z.name,
        color,
        points: [
          { time: z.from, price: z.low },
          { time: z.to, price: z.high },
        ],
      }),
    );
  }
  expect(
    marks.filter((m) => m.shape === "rectangle" && m.text === "FVG"),
  ).toHaveLength(2);
  expect(
    drawings(run, { ...q, showHistory: true }).filter(
      (m) => m.shape === "rectangle" && m.text === "FVG",
    ),
  ).toHaveLength(5);
  expect(zones).toEqual(before);
});

it("marks a closed-through FVG invalidated while retaining the confirmed historical setup", () => {
  const rows = [
    [100, 101, 99, 100],
    [100, 107, 100, 106],
    [106, 109, 104, 108],
    [108, 109, 102, 105],
    [105, 111, 104.5, 110],
    [110, 111, 98, 99],
  ].map(([open, high, low, close], i) => ({
    time: at(i),
    open: open!,
    high: high!,
    low: low!,
    close: close!,
  }));
  const req = { ...q, layers: ["fvg"] as Request["layers"] };
  const run = evaluate(rows, at(6), defaults, q.selected, 5);
  chartSetups(run, req);
  expect(run.zones).toContainEqual(
    expect.objectContaining({
      name: "FVG",
      low: 101,
      high: 104,
      state: "invalidated",
      to: at(5),
    }),
  );
  expect(run.signals).toContainEqual(
    expect.objectContaining({
      strategy: "FVG",
      confirmed: at(5),
      entry: 110,
      stop: 101,
    }),
  );
  expect(
    drawings(run, req).some((m) => m.shape === "rectangle" && m.text === "FVG"),
  ).toBe(false);
  expect(
    drawings(run, { ...req, showHistory: true }).some(
      (m) => m.shape === "rectangle" && m.text === "FVG",
    ),
  ).toBe(true);
});

it("suppresses overlapping text and exactly redundant geometry without moving prices or times", () => {
  const line: Mark = {
    shape: "trend_line",
    text: "ORB H",
    points: [
      { time: at(0), price: 105 },
      { time: at(19), price: 105 },
    ],
  };
  const text = (name: string, price: number): Mark => ({
    shape: "text",
    text: name,
    points: [{ time: at(19), price }],
  });
  const marks = [
    line,
    { ...line, text: "Duplicate level" },
    { ...line, points: line.points.map((p) => ({ ...p, price: 105.1 })) },
    text("FVG", 105.1),
    text("ORB H", 105),
    text("Support", 97),
    text("Angel One chart-only · Hybrid unverified", 108),
  ];
  const before = structuredClone(marks);
  const result = compactMarks(marks, bars, step);
  expect(result.filter((m) => m.shape === "trend_line")).toHaveLength(2);
  expect(result).toContainEqual(text("ORB H", 105));
  expect(result).toContainEqual(text("Support", 97));
  expect(result).not.toContainEqual(text("FVG", 105.1));
  expect(result).toContainEqual(
    text("Angel One chart-only · Hybrid unverified", 108),
  );
  expect(
    result.every((m) =>
      before.some((b) => JSON.stringify(b) === JSON.stringify(m)),
    ),
  ).toBe(true);
  expect(marks).toEqual(before);
});

it("independently excludes every hidden or disabled toolbar group without changing its analytical signals", () => {
  const run = evaluate(bars, at(20), defaults, q.selected, 5);
  run.zones = [
    zone("PDH / PDL", 90, 114, 0, 1),
    zone("ORB", 95, 106, 0, 1),
    zone("Support", 88, 88, 11, 1),
    zone("FVG", 91, 94, 4, 1),
    zone("Liquidity sweep", 86, 86, 9, 1),
  ];
  run.signals = [
    signal("15m ORB", 12, 90, 125),
    signal("Big Bar", 13, 89, 126),
    signal("Liquidity Sweep", 14, 88, 127),
    signal("FVG", 15, 87, 128),
    signal("Morning Scalp", 16, 86, 129),
  ];
  const before = structuredClone(run.signals);
  const all = { ...q, showHistory: true };
  const marks = drawings(run, all);
  for (const group of q.layers!) {
    expect(
      marks.some((m) => m.group === group),
      group,
    ).toBe(true);
    const hidden = drawings(run, { ...all, hiddenLayers: [group] });
    expect(
      hidden.some((m) => m.group === group),
      group,
    ).toBe(false);
    expect(hidden.some((m) => m.group && m.group !== group)).toBe(true);
    const disabled = drawings(run, {
      ...all,
      layers: q.layers!.filter((g) => g !== group),
    });
    expect(
      disabled.some((m) => m.group === group),
      group,
    ).toBe(false);
  }
  expect(drawings(run, { ...all, hiddenLayers: q.layers }, true)).toEqual([]);
  expect(run.signals).toEqual(before);
  expect(
    candidates(run, "NIFTY 50", { ...all, hiddenLayers: q.layers }),
  ).toEqual(candidates(run, "NIFTY 50", all));
});

it("allows every distinct visible history setup beyond the current five-reference cap", () => {
  const signals = Array.from({ length: 10 }, (_, i) =>
    signal(i % 2 ? "FVG" : "Big Bar", i + 1, 90 - i, 125 + i),
  );
  expect(toolbarSignals(signals, bars, true, "all")).toEqual(signals);
  expect(toolbarSignals(signals, bars, true, true)).toHaveLength(2);
  expect(toolbarSignals(signals, bars, true)).toHaveLength(5);
});
