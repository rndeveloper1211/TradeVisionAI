import { chartSetups, candidates } from "./strategy-adapter";
import { continuousSession } from "../../shared/daily-trade";
import { readAngel, readVerifiedChart } from "./angel-series";
import { chartAccess } from "./daily-levels";
import { syncLayer, type Mark } from "./five-minute-patterns";
import type { Capture } from "../capture/capture";
import type { IndexScanner } from "../indices/scanner";
import {
  compareBars,
  dayOpen,
  type Candle,
} from "../../shared/chart-strategies";
import { aggregate } from "../../shared/research/indicators";
import { evaluate, modules, type Run } from "../../shared/research/engine";
import type {
  Request,
  Report,
  ToolbarLayer,
} from "../../shared/research/request";
import {
  rankedStructure,
  matchedMinutes,
} from "../../shared/research/chart-structure";
import {
  settleSetup,
  outcomeText,
} from "../../shared/research/toolbar-backtest";
import { session } from "./indstocks";
import {
  compactMarks,
  palette,
  signalOutcome,
  toolbarSignals,
  toolbarZones,
  zoneColor,
  zoneLayer,
  signalLayer,
} from "./chart-presentation";

export function drawings(
  run: Run,
  req: Request,
  chartOnly = false,
  view?: { from: number; to: number },
  previous = false,
  viewportHistory?: boolean,
) {
  const marks: Mark[] = [];
  const last = run.today.at(-1);
  if (!last) return marks;
  const visible = (group: ToolbarLayer | undefined) =>
    !req.toolbar ||
    (!!group &&
      (!req.layers || req.layers.includes(group)) &&
      !req.hiddenLayers?.includes(group));
  if (req.toolbar && req.layers && !req.layers.some(visible)) return marks;
  const label = (
    text: string,
    time: number,
    price: number,
    color?: string,
    group?: ToolbarLayer,
  ) =>
    marks.push({
      shape: "text",
      text,
      points: [{ time, price }],
      color,
      group,
    });
  if (previous)
    label(
      (viewportHistory !== undefined ? "History " : "Previous session ") +
        new Date((dayOpen(last.time) + 19800) * 1000)
          .toISOString()
          .slice(0, 10) +
        (viewportHistory !== undefined
          ? " · Angel One refs"
          : " · historical refs") +
        (chartOnly ? " · Hybrid unverified" : ""),
      last.time,
      last.high,
      palette.warning,
    );
  else if (chartOnly)
    label(
      "Angel One chart-only · Hybrid unverified",
      last.time,
      last.high,
      palette.warning,
    );
  function line(
    text: string,
    from: number,
    to: number,
    price: number,
    color?: string,
    group?: ToolbarLayer,
  ) {
    if (to > from)
      marks.push({
        shape: "trend_line",
        text,
        color,
        group,
        points: [
          { time: from, price },
          { time: to, price },
        ],
      });
    label(text, to, price, color, group);
  }
  if (
    req.toolbar
      ? !!req.layers?.includes("bigbar") && visible("bigbar")
      : req.selected.includes(modules[4]!.name)
  ) {
    for (const key of ["fast", "slow"] as const) {
      const points = run.today
        .filter((v) => Number.isFinite(v[key]))
        .map((v) => ({ time: v.time, price: v[key] }));
      if (points.length >= 2)
        marks.push({
          shape: "path",
          text: key === "fast" ? "Fast EMA" : "Slow EMA",
          group: "bigbar",
          points,
        });
    }
  }
  if (!req.toolbar && req.selected.some((n) => n.startsWith("VWAP"))) {
    const points = run.today
      .filter((b) => Number.isFinite(b.vwap))
      .map((b) => ({ time: b.time, price: b.vwap }));
    if (points.length > 1) marks.push({ shape: "path", text: "VWAP", points });
  }
  const zones = req.toolbar
    ? toolbarZones(
        run.zones.filter((z) => visible(zoneLayer(z.name))),
        last,
        !!req.showHistory || previous,
      )
    : run.zones;
  const structure = zones.filter((z) =>
    ["Support", "Resistance", "Supply zone", "Demand zone"].includes(z.name),
  );
  const other = zones.filter((z) => !structure.includes(z));
  const levels = other.filter(
    (z) => z.high === z.low || z.name === "ORB" || z.name === "PDH / PDL",
  );
  for (const z of [
    ...other
      .filter((z) => !levels.includes(z))
      .slice(viewportHistory ? 0 : -20),
    ...levels.slice(viewportHistory ? 0 : -15),
    ...structure,
  ]) {
    const color = zoneColor(z.name);
    const group = zoneLayer(z.name);
    if (z.name === "ORB" || z.name === "PDH / PDL") {
      line(
        z.name === "ORB" ? "ORB H" : "PDH",
        z.from,
        z.to,
        z.high,
        color,
        group,
      );
      line(
        z.name === "ORB" ? "ORB L" : "PDL",
        z.from,
        z.to,
        z.low,
        color,
        group,
      );
      continue;
    }
    if (z.high === z.low) {
      line(z.label ?? z.name, z.from, z.to, z.high, color, group);
      continue;
    }
    if (z.to > z.from)
      marks.push({
        shape: "rectangle",
        text: z.name,
        color,
        group,
        points: [
          { time: z.from, price: z.low },
          { time: z.to, price: z.high },
        ],
        direction: z.side === -1 ? "bearish" : "bullish",
      });
    label(
      z.label ?? z.name + (z.state ? " · " + z.state : ""),
      z.to,
      z.high,
      color,
      group,
    );
  }
  const step = req.settings.primary * 60;
  const signals = run.signals.filter(
    (v) =>
      v.confirmed > dayOpen(last.time) &&
      visible(signalLayer(v.strategy)) &&
      (!req.toolbar ||
        req.showHistory ||
        previous ||
        settleSetup(v, run.today, step, last.time + step).outcome === "active"),
  );
  for (const s of req.toolbar
    ? toolbarSignals(
        signals,
        run.today,
        !!req.showHistory || previous,
        viewportHistory ? "all" : previous,
      )
    : signals.slice(-5)) {
    const t = s.confirmed - step;
    const settlement = req.toolbar
      ? settleSetup(s, run.today, step, last.time + step)
      : undefined;
    const outcome = settlement ? undefined : signalOutcome(s, run.today);
    const invalid =
      outcome &&
      (s.side === 1 ? outcome.low <= s.stop : outcome.high >= s.stop);
    const end = Math.max(
      t,
      Math.min(last.time, settlement?.barTime ?? outcome?.time ?? last.time),
    );
    const group = signalLayer(s.strategy);
    const name =
      (previous ? "Historical ref · " : chartOnly ? "Chart-only ref · " : "") +
      s.strategy;
    marks.push({
      shape: s.side === 1 ? "arrow_up" : "arrow_down",
      text: name + (s.side === 1 ? " Long" : " Short"),
      points: [{ time: t, price: s.entry }],
      color: s.side === 1 ? palette.support : palette.resistance,
      hideText: req.toolbar || undefined,
      group,
    });
    // Arrow labels and entry text previously repeated the full strategy name.
    // Keep the full reference on the arrow record; compact mode uses one label.
    line(
      (req.toolbar ? s.strategy + (s.side === 1 ? " L" : " S") : name) +
        " entry ref",
      t,
      end,
      s.entry,
      palette.entry,
      group,
    );
    line(
      chartOnly || previous ? "Ref SL" : "SL",
      t,
      end,
      s.stop,
      palette.stop,
      group,
    );
    line(
      chartOnly || previous ? "Ref target" : "Target",
      t,
      end,
      s.target,
      palette.target,
      group,
    );
    if (s.t1 !== undefined)
      line(
        chartOnly || previous ? "Ref T1" : "T1",
        t,
        end,
        s.t1,
        palette.target,
        group,
      );
    if (settlement && (previous || req.showHistory)) {
      label(
        s.strategy + " · " + outcomeText[settlement.outcome],
        settlement.barTime ?? t,
        settlement.exit ??
          (settlement.outcome === "ambiguous"
            ? run.today.find((b) => b.time === settlement.barTime)?.close
            : undefined) ??
          s.entry,
        settlement.outcome === "target"
          ? palette.target
          : settlement.outcome === "stop"
            ? palette.stop
            : palette.warning,
        group,
      );
    } else if (invalid) label("Invalidated", end, s.stop, palette.stop, group);
  }
  return req.toolbar ? compactMarks(marks, run.bars, step, view) : marks;
}
// The chart owns the time/price transform. Keep these IDs separate from user drawings.
export async function overlay(
  capture: Capture,
  tab: string | undefined,
  marks: Mark[],
  symbol?: string,
  minutes?: number,
  layer:
    | "research"
    | "structure"
    | "history"
    | "backtest"
    | "smoke" = "research",
  view?: { from: number; to: number },
  flash = false,
) {
  const nativeBacktest = layer === "backtest";
  const current = await capture.verify(
    undefined,
    nativeBacktest,
    false,
    nativeBacktest,
  );
  if (
    current.source !== (flash ? "ind-flash" : "angel-one") ||
    current.current.tab.id !== tab
  )
    throw Error("Chart tab changed.");
  const script =
    "(async (access,sync,marks,symbol,resolution,layer,view)=>{const {chart}=access();return sync(layer,access,marks,symbol??chart.symbol(),resolution??chart.resolution(),view)})";
  await current.wc.executeJavaScript(
    script +
      "(" +
      (flash
        ? "(()=>(" + chartAccess.toString() + ")(false,true))"
        : chartAccess.toString()) +
      "," +
      syncLayer.toString() +
      "," +
      JSON.stringify(marks) +
      "," +
      JSON.stringify(symbol ?? null) +
      "," +
      JSON.stringify(minutes ? String(minutes) : null) +
      "," +
      JSON.stringify(layer) +
      "," +
      JSON.stringify(view ?? null) +
      ")",
  );
}
export async function plotStructure(capture: Capture, tab: string | undefined) {
  try {
    const series = await readVerifiedChart(capture, null, false);
    if (
      series.tab !== tab ||
      !series.comparison?.matched ||
      series.comparison.different ||
      series.comparison.unmatched
    )
      throw Error("Chart export and broker history not reconciled");
    const minutes = Number(series.view.resolution),
      step = minutes * 60;
    const asOf = series.asOf - 2,
      start = dayOpen(asOf);
    const expected =
      start + Math.floor((Math.min(start + 22500, asOf) - start) / step) * step;
    const last = series.bars.at(-1);
    if (
      !last ||
      expected <= start ||
      last.time !== expected - step ||
      last.time > series.view.to ||
      last.time < series.view.from
    )
      throw Error("No current verified candles in view. Use Latest candles.");
    const today = series.bars.filter((b) => b.time >= start);
    if (
      today.length !== (expected - start) / step ||
      today.some((b, i) => b.time !== start + i * step)
    )
      throw Error("Missing or incomplete session candles");
    const marks: Mark[] = rankedStructure(today, minutes).flatMap((z) => {
      const result: Mark[] = [];
      if (z.to > z.from)
        result.push({
          shape: z.high === z.low ? "trend_line" : "rectangle",
          direction: z.side === 1 ? "bullish" : "bearish",
          text: z.name,
          color: zoneColor(z.name),
          points: [
            { time: z.from, price: z.low },
            { time: z.to, price: z.high },
          ],
        });
      result.push({
        shape: "text",
        text: z.label ?? z.name + (z.high !== z.low ? " · " + z.state : ""),
        color: zoneColor(z.name),
        points: [{ time: z.to, price: z.high }],
      });
      return result;
    });
    if (Date.now() / 1000 - asOf > 25) throw Error("Chart snapshot expired");
    await overlay(
      capture,
      tab,
      compactMarks(marks, series.bars, step, series.view),
      series.symbol,
      minutes,
      "structure",
    );
  } catch (error) {
    await overlay(capture, tab, [], undefined, undefined, "structure").catch(
      () => undefined,
    );
    throw error;
  }
}
export function fresh(bars: Candle[], time: number, step: number) {
  const start = dayOpen(time),
    end = start + 22500;
  const expected =
    start + Math.floor((Math.min(end, time) - start) / step) * step;
  return (
    expected > start &&
    bars.at(-1)?.time === expected - step &&
    time < end + step
  );
}
function marketOpen(time: number) {
  const s = session(time);
  return !s.weekend && time >= s.open && time < s.end;
}
// Closed-market chart review is deliberately separate from live eligibility.
function completeClosedSession(bars: Candle[], cutoff: number, step: number) {
  const s = session(cutoff);
  const rows = bars.filter((b) => b.time >= s.open);
  return (
    !s.weekend &&
    cutoff === s.end &&
    rows.length === (s.end - s.open) / step &&
    rows.every((b, i) => b.time === s.open + i * step)
  );
}
// Find the closest earlier *loaded* session in either validated tape. If
// that date is incomplete, do not substitute an older day or invent candles.
function previousOpen(
  bars: readonly Candle[],
  minutes: readonly Candle[] | undefined,
  current: number,
) {
  let open: number | undefined;
  for (const row of [...bars, ...(minutes ?? [])]) {
    const day = dayOpen(row.time);
    if (day < current && (open === undefined || day > open)) open = day;
  }
  return open;
}

function previousDrawings(
  req: Request,
  report: Report,
  bars: Candle[],
  minutes: Candle[] | undefined,
  view: { from: number; to: number },
): { marks: Mark[]; info: NonNullable<Report["previousSession"]> } {
  const step = req.settings.primary * 60;
  const open = previousOpen(bars, minutes, dayOpen(report.asOf));
  if (open === undefined)
    return {
      marks: [] as Mark[],
      info: { issue: "No earlier session loaded" },
    };
  const cutoff = open + 22500;
  const unavailable = (issue: string) => ({
    marks: [] as Mark[],
    info: { open, issue },
  });
  const prefix = bars.filter((b) => b.time + step <= cutoff);
  const remotePrefix = minutes?.filter((b) => b.time + 60 <= cutoff);
  if (
    !completeClosedSession(prefix, cutoff, step) ||
    (minutes &&
      (!remotePrefix || !completeClosedSession(remotePrefix, cutoff, 60)))
  )
    return unavailable("Earlier session missing or incomplete");
  if (remotePrefix) {
    const day = prefix.filter((b) => b.time >= open);
    const reference = aggregate(remotePrefix, req.settings.primary).filter(
      (b) => b.time >= open,
    );
    const comparison = compareBars(day, reference);
    if (
      comparison.matched !== day.length ||
      comparison.unmatched ||
      comparison.referenceOnly ||
      (comparison.different && !report.chartOnly)
    )
      return unavailable("Earlier session not reconciled");
  }
  try {
    // No current/future candles, alerts, candidate enrichment or paper lock.
    const run = evaluate(
      prefix,
      cutoff,
      req.settings,
      req.selected,
      req.settings.primary,
      undefined,
      { instrumentId: report.index },
    );
    const historicalRequest = { ...req, paper: false, showHistory: true };
    chartSetups(run, historicalRequest);
    const marks = drawings(
      run,
      historicalRequest,
      !!report.chartOnly,
      view,
      true,
    );
    return { marks, info: { open, objects: marks.length } };
  } catch {
    return unavailable("Earlier session could not be evaluated");
  }
}

export async function research(
  req: Request,
  capture: Capture,
  scanner: IndexScanner,
) {
  try {
    return await compute(req, capture, scanner);
  } catch (error) {
    if (req.mode !== "INDmoney" && req.draw && !req.clear)
      await overlay(capture, req.tab, []).catch(() => undefined);
    throw error;
  }
}
async function compute(
  req: Request,
  capture: Capture,
  scanner: IndexScanner,
): Promise<Report[]> {
  const { mode, tab, settings: p, selected } = req;
  if (req.clear) {
    if (mode !== "INDmoney") await overlay(capture, tab, []);
    return [];
  }
  if (selected.some((n) => !modules.some((m) => m.name === n)))
    throw Error("Unknown strategy");
  const generation = scanner.generation;
  const angel =
    mode === "INDmoney"
      ? undefined
      : await readAngel(
          capture,
          p.primary,
          !req.toolbar && selected.includes(modules[8]!.name),
        );
  if (angel && angel.tab !== tab) throw Error("Active chart changed.");
  const wanted =
    angel && req.follow ? [angel.index] : [...new Set(req.indices)];
  const clock = angel?.asOf ?? Math.floor(Date.now() / 1000);
  const snapshotAt = clock - 2;
  const historical = !!(req.toolbar && angel && !marketOpen(snapshotAt));
  const lastChartBar = angel?.bars.at(-1);
  const asOf =
    historical && lastChartBar ? session(lastChartBar.time).end : snapshotAt;
  const remote =
    mode === "Angel One"
      ? undefined
      : await scanner.researchHistory(angel ? [angel.index] : wanted, clock);
  if (scanner.generation !== generation)
    throw Error("Scanner connection or settings changed");
  const reports: Report[] = [];
  const step = p.primary * 60;
  for (const index of wanted) {
    const stream = remote && scanner.live?.(index);
    const report: Report = {
      index,
      asOf,
      historical: historical || undefined,
      source: mode,
      socket: historical ? undefined : stream?.socket,
      liveBar: historical ? undefined : stream?.developing,
    };
    reports.push(report);
    try {
      if (angel && angel.index !== index)
        throw Error("No verified active chart for this index");
      const minutes = remote?.get(index);
      if (remote && !minutes?.length)
        throw Error(
          "No verified history. Check index master ID and connection.",
        );
      const bars = angel?.bars ?? aggregate(minutes ?? [], p.primary);
      if (angel) {
        report.legend = angel.legend;
        report.comparison = angel.comparison;
        report.symbol = angel.symbol;
        report.developing = historical ? undefined : angel.developing;
        report.visible = bars.filter(
          (b) => b.time >= angel.view.from && b.time <= angel.view.to,
        ).length;
        if (!report.visible || angel.view.to < (bars.at(-1)?.time ?? 0)) {
          const prior = previousOpen(bars, minutes, dayOpen(asOf));
          if (
            req.toolbar &&
            req.previousSession &&
            req.draw &&
            prior !== undefined &&
            report.visible &&
            angel.view.to >= prior &&
            angel.view.from < prior + 22500
          )
            report.historyView = true;
          else throw Error("Latest bars outside view. Use Latest candles.");
        }
        if (
          !angel.comparison?.matched ||
          angel.comparison.different ||
          angel.comparison.unmatched
        )
          throw Error(
            angel.comparison
              ? `Chart export and broker history not reconciled (${angel.comparison.different} OHLC differences, ${angel.comparison.unmatched} missing timestamps)`
              : "Chart export and broker history not reconciled (history unavailable)",
          );
      }
      if (!historical && !fresh(bars, asOf, step))
        throw Error("Missing or stale session bars");
      if (mode === "Hybrid") {
        const other = aggregate(minutes ?? [], p.primary);
        const match = (report.hybrid = compareBars(bars, other));
        if (
          other.some(
            (b) =>
              b.time >= dayOpen(asOf) && !bars.some((a) => a.time === b.time),
          )
        )
          throw Error("Hybrid missing chart candle");
        if (!match.matched || match.different || match.unmatched) {
          const issue = `Hybrid timestamp or OHLC mismatch (${match.different} OHLC differences, ${match.unmatched} missing INDmoney timestamps, max price difference ${match.maxDeviation.toFixed(4)})`;
          // A price discrepancy is not evidence of missing/invalid candles.
          // Allow the toolbar to draw from its independently reconciled
          // Angel One chart; never treat that preview as Hybrid verification.
          // Missing timestamps, stale sessions and Research Lab stay strict.
          if (
            !req.toolbar ||
            !req.draw ||
            !match.matched ||
            !match.different ||
            match.unmatched
          )
            throw Error(issue);
          report.chartOnly = issue;
          report.source = "Angel One";
          delete report.socket;
          delete report.liveBar;
        }
      }
      if (historical) {
        if (
          asOf > snapshotAt ||
          !completeClosedSession(bars, asOf, step) ||
          (minutes && !completeClosedSession(minutes, asOf, 60))
        )
          throw Error("Historical session missing or incomplete");
      } else if (
        !continuousSession(bars, asOf, step) ||
        (minutes && !continuousSession(minutes, asOf, 60))
      )
        throw Error("Stale or incomplete session candles");
      if (Date.now() / 1000 - snapshotAt > 25) throw Error("Snapshot expired");
      report.run = evaluate(
        report.chartOnly ? bars : (minutes ?? bars),
        asOf,
        p,
        selected,
        minutes && !report.chartOnly ? 1 : p.primary,
        angel?.minutes,
        // The verified history ID establishes the spot instrument, not the
        // provenance of a numeric volume field. Keep reported volume for
        // display; do not authorize traded-volume indicators from spot data.
        { instrumentId: index },
      );
      chartSetups(report.run, req);
      if (req.toolbar && req.layers?.includes("structure") && angel) {
        const start = report.run.today[0]?.time ?? dayOpen(asOf);
        const chart = bars.filter((b) => b.time + step <= asOf);
        let first = chart.findIndex((b) => b.time >= start);
        while (first > 0 && first >= 22500 / step) {
          const previous = chart[first - 1]!;
          const priorOpen = dayOpen(previous.time);
          const offset = first - 22500 / step;
          if (
            chart[offset]!.time !== priorOpen ||
            previous.time + step !== priorOpen + 22500
          )
            break;
          first = offset;
        }
        chart.splice(0, Math.max(0, first));
        const matched =
          minutes?.length && !report.chartOnly
            ? matchedMinutes(
                chart.filter((b) => b.time >= minutes[0]!.time),
                p.primary,
                minutes,
              )
            : undefined;
        report.run.zones = report.run.zones.filter(
          (z) => zoneLayer(z.name) !== "structure",
        );
        report.run.zones.push(
          ...rankedStructure(chart, p.primary, matched).map((z) => ({
            ...z,
            from: Math.max(start, z.from),
          })),
        );
      }
      report.candidates =
        historical || report.chartOnly || report.historyView
          ? []
          : candidates(report.run, index, req);
      report.minutes = report.chartOnly
        ? undefined
        : (minutes ?? angel?.minutes);
    } catch (error) {
      delete report.run;
      delete report.candidates;
      report.issue = (error as Error).message;
    }
  }
  const liveReports = reports.filter(
    (r) => r.run && !r.chartOnly && !r.historyView,
  );
  if (
    !historical &&
    req.paper &&
    remote &&
    liveReports.length &&
    scanner.canSelectPaper("research")
  ) {
    await scanner.enrich(
      liveReports.flatMap((r) => r.candidates ?? []),
      "research",
    );
    if (scanner.generation !== generation)
      throw Error("Scanner connection or settings changed");
  }
  function current(r: Report, now: number) {
    const minutes = remote?.get(r.index);
    if (historical)
      return (
        !!r.run &&
        now - snapshotAt <= 25 &&
        !marketOpen(now - 2) &&
        completeClosedSession(r.run.bars, asOf, step) &&
        (!remote || (!!minutes && completeClosedSession(minutes, asOf, 60)))
      );
    return (
      !!r.run &&
      now - r.asOf <= 25 &&
      fresh(r.run.bars, now - 2, step) &&
      continuousSession(r.run.bars, now - 2, step) &&
      (!remote || (!!minutes && continuousSession(minutes, now - 2, 60)))
    );
  }
  for (const r of reports)
    if (r.run && !current(r, Math.floor(Date.now() / 1000))) {
      delete r.run;
      delete r.candidates;
      r.issue = "New candle closed. Refresh data.";
    }
  if (angel) {
    const r = reports.find((r) => r.index === angel.index);
    const marks =
      r?.run && req.draw && !r.historyView
        ? drawings(r.run, req, !!r.chartOnly, angel.view)
        : [];
    if (r?.run && req.draw && req.toolbar && req.previousSession) {
      const previous = previousDrawings(
        req,
        r,
        angel.bars,
        remote?.get(r.index),
        angel.view,
      );
      r.previousSession = previous.info;
      marks.push(...previous.marks);
      if (r.historyView && previous.info.issue) r.issue = previous.info.issue;
    }
    try {
      await overlay(capture, tab, marks, angel.symbol, p.primary);
      if (r) {
        r.overlay = marks.length + " chart objects";
        if (r.run && !current(r, Math.floor(Date.now() / 1000))) {
          delete r.run;
          delete r.candidates;
          r.issue = "New candle closed. Refresh data.";
          await overlay(capture, tab, [], angel.symbol, p.primary);
          r.overlay = "0 chart objects";
        }
      }
    } catch {
      if (r) {
        r.overlay = "Drawings unavailable or chart changed";
        r.issue = "Could not reverify chart";
        await overlay(capture, tab, [], angel.symbol, p.primary).catch(
          () => undefined,
        );
        delete r.candidates;
        delete r.run;
      }
    }
  }
  if (generation !== scanner.generation)
    throw Error("Scanner connection or settings changed");
  // Chart-only strategy marks are display references, not signal records.
  for (const r of reports)
    if ((r.chartOnly || r.historyView) && r.run) r.run.signals = [];
  if (!historical && req.paper && liveReports.length) {
    const now = Math.floor(Date.now() / 1000);
    scanner.selectPaper(
      liveReports.flatMap((r) => (current(r, now) ? (r.candidates ?? []) : [])),
      now,
      "research",
    );
    const state = scanner.snapshot();
    for (const r of liveReports) {
      r.pick = state.dailyTrade;
      r.dailyIssue = state.dailyIssue;
    }
  }
  return reports;
}
