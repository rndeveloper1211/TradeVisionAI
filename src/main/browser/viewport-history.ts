import type { Capture } from "../capture/capture";
import {
  compareBars,
  dayOpen,
  type Candle,
} from "../../shared/chart-strategies";
import type {
  ChartHistoryReport,
  ChartHistoryRequest,
  Request,
} from "../../shared/research/request";
import { evaluate, modules } from "../../shared/research/engine";
import { defaults } from "../../shared/research/config";
import { verifiedStructure } from "../../shared/research/chart-structure";
import { readVerifiedChart } from "./angel-series";
import { chartSetups } from "./strategy-adapter";
import { drawings, overlay } from "./research";
import { compactMarks, palette, zoneColor } from "./chart-presentation";
import type { Mark } from "./five-minute-patterns";

const DAY = 86400;
const SESSION = 22500;
const MAX_OBJECTS = 1200;
type DateBars = Map<number, Candle[]>;
type ChartHistory = Awaited<ReturnType<typeof readVerifiedChart>>;

export function bySession(bars: Candle[]): DateBars {
  const sessions: DateBars = new Map();
  for (const b of bars) {
    const open = dayOpen(b.time);
    const rows = sessions.get(open) ?? [];
    rows.push(b);
    sessions.set(open, rows);
  }
  return sessions;
}

// The last interval of the 375-minute session can be shorter on a 30m/60m
// chart. Require its real completion at 15:30, never synthesize a full bar.
export function sessionCloses(
  rows: Candle[],
  open: number,
  asOf: number,
  step: number,
) {
  const expected: number[] = [];
  for (
    let t = open;
    t < open + SESSION && Math.min(t + step, open + SESSION) <= asOf;
    t += step
  )
    expected.push(t);
  return (
    expected.length > 0 &&
    rows.length === expected.length &&
    rows.every((b, i) => b.time === expected[i])
  );
}

export function reconciledSession(
  bars: Candle[],
  other: Candle[],
  open: number,
  asOf: number,
  step: number,
) {
  if (
    !sessionCloses(bars, open, asOf, step) ||
    !sessionCloses(other, open, asOf, step)
  )
    return false;
  const match = compareBars(bars, other);
  return (
    match.matched === bars.length &&
    !match.different &&
    !match.unmatched &&
    !match.referenceOnly
  );
}

export function toolbarRun(
  rows: Candle[],
  open: number,
  req: Request,
  symbol: string,
) {
  const resolution = req.settings.primary;
  const run = evaluate(
    rows,
    open + SESSION,
    req.settings,
    req.selected,
    resolution,
    undefined,
    { instrumentId: symbol },
  );
  chartSetups(run, req);
  return run;
}

function earlierWeekday(open: number) {
  let prior = open - DAY;
  while ([0, 6].includes(new Date(prior * 1000).getUTCDay())) prior -= DAY;
  return prior;
}
// Do not bridge an unverified/missing weekday with a fabricated candle.
export function prefix(sessions: DateBars, open: number, days: number) {
  const rows: Candle[][] = [];
  for (let day = open; day >= open - days * DAY; day = earlierWeekday(day)) {
    const group = sessions.get(day);
    if (!group) break;
    rows.unshift(group);
  }
  return rows.flat();
}

function structureMarks(
  rows: Candle[],
  day: Candle[],
  open: number,
  series: ChartHistory,
  step: number,
) {
  const last = day.at(-1)!;
  const marks: Mark[] = [];
  for (const z of verifiedStructure(rows)) {
    const from = Math.max(open, z.from);
    const to = Math.min(last.time, z.to);
    if (to < from) continue;
    const color = zoneColor(z.name);
    if (to > from)
      marks.push({
        group: "structure",
        shape: z.high === z.low ? "trend_line" : "rectangle",
        text: z.name,
        direction: z.side === 1 ? "bullish" : "bearish",
        color,
        points: [
          { time: from, price: z.low },
          { time: to, price: z.high },
        ],
      });
    marks.push({
      group: "structure",
      shape: "text",
      text: z.name,
      color,
      points: [{ time: to, price: z.high }],
    });
  }
  if (marks.length)
    marks.push({
      shape: "text",
      text:
        "History " +
        new Date((open + 19800) * 1000).toISOString().slice(0, 10) +
        " · Angel One refs",
      color: palette.warning,
      points: [{ time: last.time, price: last.high }],
    });
  return compactMarks(marks, day, step, series.view);
}

// A pure visual history plan. No scanner, token, paper lock, alerts or order
// capability belongs on this path.
export function viewportPlan(
  req: ChartHistoryRequest,
  series: ChartHistory,
): { marks: Mark[]; report: ChartHistoryReport } {
  const resolution = Number(series.view.resolution);
  const step = resolution * 60;
  const asOf = series.asOf - 2;
  const report: ChartHistoryReport = {
    resolution: series.view.resolution,
    sessions: 0,
    skipped: 0,
    objects: 0,
    setups: 0,
  };
  const layers = req.layers.filter((g) => !req.hiddenLayers?.includes(g));
  const strategies =
    (resolution === 1 || resolution === 5) &&
    layers.some((g) => g !== "structure");
  if (!layers.length) return { marks: [], report };
  if (!series.reference)
    return {
      marks: [],
      report: { ...report, issue: "Angel broker history unavailable" },
    };
  const chart = bySession(series.bars),
    remote = bySession(series.reference);
  const verified: DateBars = new Map();
  const dates = [...new Set([...chart.keys(), ...remote.keys()])].sort(
    (a, b) => a - b,
  );
  for (const open of dates) {
    const bars = chart.get(open) ?? [];
    const other = remote.get(open) ?? [];
    if (reconciledSession(bars, other, open, asOf, step))
      verified.set(open, bars);
  }
  const inView = (open: number) =>
    open <= series.view.to &&
    open + SESSION > series.view.from &&
    open !== req.excludeOpen &&
    (req.includeHistory || open === dayOpen(asOf));
  const visible = dates.filter(inView);
  const historicalRequest: Request = {
    type: "research",
    mode: "Angel One",
    follow: true,
    indices: ["NIFTY 50"],
    toolbar: true,
    draw: true,
    paper: false,
    showHistory: true,
    layers,
    selected: [modules[0]!.name],
    settings: { ...defaults, primary: resolution === 1 ? 1 : 5 },
    stopPoints: req.stopPoints,
  };
  function build(all: boolean) {
    const marks: Mark[] = [];
    const stats = {
      sessions: 0,
      skipped: 0,
      first: undefined as number | undefined,
      last: undefined as number | undefined,
    };
    for (const open of visible) {
      const day = verified.get(open);
      const complete = asOf >= open + SESSION;
      if (!day || (!complete && strategies && !layers.includes("structure"))) {
        stats.skipped++;
        continue;
      }
      let own: Mark[] = [];
      if (strategies && complete) {
        // Bounded warmup identical to the regular chart research horizon.
        const rows = prefix(verified, open, 6);
        const run = toolbarRun(rows, open, historicalRequest, series.symbol);
        own = drawings(run, historicalRequest, true, series.view, true, all);
      } else if (layers.includes("structure")) {
        // Higher-minute candles need earlier sessions to confirm a 3+3 pivot
        // and get ATR warm-up. Preserve exactly the chart's own resolution.
        own = structureMarks(
          prefix(
            verified,
            open,
            Math.max(6, 2 * Math.ceil(30 / Math.ceil(375 / resolution)) + 2),
          ),
          day,
          open,
          series,
          step,
        );
      }
      stats.sessions++;
      stats.first ??= open;
      stats.last = open;
      marks.push(...own);
    }
    return { marks, stats };
  }
  try {
    let planned = build(!!req.showAllSetups);
    if (planned.marks.length > MAX_OBJECTS && req.showAllSetups) {
      planned = build(false);
      report.compact = true;
    }
    Object.assign(report, planned.stats);
    if (planned.marks.length > MAX_OBJECTS)
      return {
        marks: [],
        report: {
          ...report,
          issue: "Too many chart objects. Zoom in or hide some strategies.",
        },
      };
    report.objects = planned.marks.length;
    report.setups = planned.marks.filter((mark) =>
      mark.shape.startsWith("arrow_"),
    ).length;
    if (!report.sessions && report.skipped)
      report.issue = "Visible sessions missing, incomplete or not reconciled";
    else if (!report.sessions && req.includeHistory && !visible.length)
      report.issue = "No earlier loaded session in view";
    return { marks: planned.marks, report };
  } catch {
    return {
      marks: [],
      report: { ...report, issue: "Visible history could not be evaluated" },
    };
  }
}

export async function plotViewportHistory(
  req: ChartHistoryRequest,
  capture: Capture,
): Promise<ChartHistoryReport> {
  try {
    if (req.clear || !req.layers.some((g) => !req.hiddenLayers?.includes(g))) {
      await overlay(capture, req.tab, [], undefined, undefined, "history");
      return { resolution: "", sessions: 0, skipped: 0, objects: 0, setups: 0 };
    }
    const series = await readVerifiedChart(capture, null, false, true);
    if (series.tab !== req.tab) throw Error("Chart tab changed.");
    const plan = viewportPlan(req, series);
    if (Date.now() / 1000 - series.asOf > 35)
      throw Error("History snapshot expired.");
    // Even history drawings must pass the native chart/time/price round-trip.
    await overlay(
      capture,
      req.tab,
      plan.marks,
      series.symbol,
      Number(series.view.resolution),
      "history",
      series.view,
    );
    return plan.report;
  } catch (error) {
    await overlay(capture, req.tab, [], undefined, undefined, "history").catch(
      () => undefined,
    );
    throw error;
  }
}
