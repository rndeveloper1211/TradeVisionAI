import type { Capture } from "../capture/capture";
import type { BigBarCheck } from "../../shared/research/toolbar-backtest";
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
import {
  verifiedStructure,
  matchedMinutes,
  frame,
  rankedStructure,
} from "../../shared/research/chart-structure";
import { identifyIndex, readVerifiedChart } from "./angel-series";
import type { IndexScanner } from "../indices/scanner";
import type { Zone } from "../../shared/research/model";
import { chartSetups } from "./strategy-adapter";
import type { OrbCheck } from "./orb-reversals";
import { drawings, overlay } from "./research";
import { compactMarks, zoneColor } from "./chart-presentation";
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
  checks?: BigBarCheck[],
  orbChecks?: OrbCheck[],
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
  chartSetups(run, req, checks, orbChecks);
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
  carried: Map<string, { line: Mark; label: Mark }>,
  ranked?: Zone[],
) {
  const prior = new Map(carried);
  carried.clear();
  const last = day.at(-1)!;
  const marks: Mark[] = [];
  for (const z of ranked ?? verifiedStructure(rows)) {
    const from = Math.max(open, z.from);
    const to = Math.min(last.time, z.to);
    if (to < from) continue;
    const color = zoneColor(z.name);
    const key = [z.name, z.from, z.low, z.high].join("/");
    const existing = prior.get(key);
    if (
      existing &&
      earlierWeekday(open) === dayOpen(existing.line.points[1]!.time)
    ) {
      existing.line.points[1]!.time = to;
      existing.label.points[0]!.time = to;
      existing.label.text = z.label ?? z.name;
      carried.set(key, existing);
      continue;
    }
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
      text: z.label ?? z.name,
      color,
      points: [{ time: to, price: z.high }],
    });
    if (to > from)
      carried.set(key, { line: marks.at(-2)!, label: marks.at(-1)! });
  }
  return marks;
}

// A pure visual history plan. No scanner, token, paper lock, alerts or order
// capability belongs on this path.
export function viewportPlan(
  req: ChartHistoryRequest,
  series: ChartHistory,
  minutes: Candle[] = [],
  failures = new Map<number, string>(),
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
  const advanced = !!req.structureSource && layers.includes("structure");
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
  const minuteDays = bySession(minutes);
  if (advanced && req.structureSource === "Hybrid") {
    report.checks = visible.map((open) => {
      const bars = chart.get(open) ?? [],
        ref = remote.get(open) ?? [];
      const until = Math.min(asOf, open + SESSION);
      const end =
        until === open + SESSION
          ? until
          : open + Math.floor((until - open) / step) * step;
      const rows = (minuteDays.get(open) ?? []).filter((b) => b.time < end);
      const expected = Math.max(0, (end - open) / 60);
      const times = new Set(rows.map((b) => b.time));
      const gaps = Array.from(
        { length: expected },
        (_, i) => open + i * 60,
      ).filter((t) => !times.has(t));
      const delta = compareBars(bars, frame(rows, 1, resolution));
      const reason = !verified.has(open)
        ? !sessionCloses(bars, open, asOf, step)
          ? "Angel chart incomplete"
          : !sessionCloses(ref, open, asOf, step)
            ? "Angel history incomplete"
            : "Angel OHLC mismatch"
        : (failures.get(open) ??
          (!rows.length
            ? "No IND candles"
            : gaps.length
              ? "Missing IND minutes"
              : delta.different
                ? "OHLC mismatch"
                : matchedMinutes(bars, resolution, rows)
                  ? "Matched"
                  : "Timestamp mismatch"));
      return {
        date: new Date(open * 1000).toISOString().slice(0, 10),
        angel: bars.length,
        reference: ref.length,
        ind: rows.length,
        expected,
        missing: gaps.length,
        firstMissing: gaps.length
          ? new Date((gaps[0]! + 19800) * 1000).toISOString().slice(11, 16)
          : undefined,
        different: delta.different,
        maxDelta: delta.maxDeviation,
        reason,
      };
    });
  }
  const historicalRequest: Request = {
    type: "research",
    mode: "Angel One",
    follow: true,
    indices: ["NIFTY 50"],
    toolbar: true,
    draw: true,
    paper: false,
    showHistory: true,
    layers: advanced ? layers.filter((g) => g !== "structure") : layers,
    precisionSweep: req.precisionSweep,
    selected: [modules[0]!.name],
    settings: { ...defaults, primary: resolution === 1 ? 1 : 5 },
    stopPoints: req.stopPoints,
  };
  function build(all: boolean) {
    if (advanced && req.structureSource === "Hybrid") report.indSessions = 0;
    const carried = new Map<string, { line: Mark; label: Mark }>();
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
      }
      if (
        layers.includes("structure") &&
        (advanced || !strategies || !complete)
      ) {
        // Higher-minute candles need earlier sessions to confirm a 3+3 pivot
        // and get ATR warm-up. Preserve exactly the chart's own resolution.
        const rows = prefix(
          verified,
          open,
          Math.max(6, 2 * Math.ceil(30 / Math.ceil(375 / resolution)) + 2),
        );
        let ranked: Zone[] | undefined;
        if (advanced) {
          let matched: Candle[] | undefined;
          if (req.structureSource === "Hybrid" && minutes.length) {
            const groups = bySession(rows);
            const parts: Candle[][] = [];
            for (const session of [...groups.values()].reverse()) {
              const checked = matchedMinutes(
                session,
                resolution,
                minuteDays.get(dayOpen(session[0]!.time)) ?? [],
              );
              if (!checked) break;
              parts.unshift(checked);
            }
            if (parts.length) {
              matched = parts.flat();
              report.indSessions = (report.indSessions ?? 0) + 1;
            }
          }
          ranked = rankedStructure(rows, resolution, matched);
        }
        own.push(...structureMarks(rows, day, open, carried, ranked));
      }
      stats.sessions++;
      stats.first ??= open;
      stats.last = open;
      marks.push(...own);
    }
    return {
      marks: strategies
        ? marks
        : compactMarks(marks, series.bars, step, series.view),
      stats,
    };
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

export async function visibleMinutes(
  req: ChartHistoryRequest,
  series: ChartHistory,
  scanner: Pick<IndexScanner, "researchHistory">,
) {
  const minutes: Candle[] = [];
  const failures = new Map<number, string>();
  const dates = [
    ...new Set([
      ...bySession(series.bars).keys(),
      ...bySession(series.reference ?? []).keys(),
    ]),
  ]
    .filter(
      (t) =>
        t <= series.view.to &&
        t + SESSION > series.view.from &&
        t !== req.excludeOpen &&
        t < series.asOf - 2 &&
        (req.includeHistory || t === dayOpen(series.asOf - 2)),
    )
    .sort((a, b) => a - b);
  let blocked = "";
  for (let i = 0; i < dates.length; ) {
    const from = dates[i]!;
    const batch: number[] = [];
    while (i < dates.length && dates[i]! < from + 7 * DAY)
      batch.push(dates[i++]!);
    const to = Math.min(series.asOf - 2, batch.at(-1)! + SESSION);
    if (blocked) {
      for (const d of batch) failures.set(d, blocked);
      continue;
    }
    try {
      const index = identifyIndex(series.description);
      const data = await scanner.researchHistory([index], series.asOf, {
        from,
        to,
      });
      minutes.push(
        ...(data.get(index) ?? []).filter(
          (b) => b.time >= from && b.time + 60 <= to,
        ),
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : "";
      const reason = msg.startsWith("Connect IND")
        ? "IND disconnected"
        : msg.startsWith("Unrecognized index")
          ? "Unsupported index"
          : msg.startsWith("Connection or settings")
            ? "Connection changed"
            : (msg.match(/^(401|403|429)\b/)?.[1] ??
              ([
                "Provider backoff",
                "HTTP 400",
                "Index history ID mismatch",
                "Invalid provider data",
                "Provider unavailable",
              ].includes(msg)
                ? msg
                : "IND request failed"));
      if (reason !== "HTTP 400") blocked = reason;
      for (const d of batch) failures.set(d, reason);
    }
  }
  return { minutes, failures };
}

export async function plotViewportHistory(
  req: ChartHistoryRequest,
  capture: Capture,
  scanner?: Pick<IndexScanner, "researchHistory">,
): Promise<ChartHistoryReport> {
  try {
    if (req.clear || !req.layers.some((g) => !req.hiddenLayers?.includes(g))) {
      await overlay(capture, req.tab, [], undefined, undefined, "history");
      return { resolution: "", sessions: 0, skipped: 0, objects: 0, setups: 0 };
    }
    const series = await readVerifiedChart(capture, null, false, true);
    if (series.tab !== req.tab) throw Error("Chart tab changed.");
    let data: Awaited<ReturnType<typeof visibleMinutes>> | undefined;
    if (
      scanner &&
      req.structureSource === "Hybrid" &&
      req.layers.includes("structure") &&
      !req.hiddenLayers?.includes("structure")
    ) {
      data = await visibleMinutes(req, series, scanner);
    }
    const plan = viewportPlan(req, series, data?.minutes, data?.failures);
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
