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
import type { Request, Report } from "../../shared/research/request";
import { marketStructure } from "../../shared/research/chart-structure";
import { session } from "./indstocks";
import {
  compactMarks,
  palette,
  signalOutcome,
  toolbarSignals,
  toolbarZones,
  zoneColor,
} from "./chart-presentation";

export function drawings(
  run: Run,
  req: Request,
  chartOnly = false,
  view?: { from: number; to: number },
) {
  const marks: Mark[] = [];
  const last = run.today.at(-1);
  if (!last) return marks;
  const label = (text: string, time: number, price: number, color?: string) =>
    marks.push({ shape: "text", text, points: [{ time, price }], color });
  if (chartOnly)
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
  ) {
    if (to > from)
      marks.push({
        shape: "trend_line",
        text,
        color,
        points: [
          { time: from, price },
          { time: to, price },
        ],
      });
    label(text, to, price, color);
  }
  if (
    req.toolbar
      ? req.layers?.includes("bigbar")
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
    ? toolbarZones(run.zones, last, !!req.showHistory)
    : run.zones;
  const structure = zones.filter((z) =>
    ["Support", "Resistance", "Supply zone", "Demand zone"].includes(z.name),
  );
  const other = zones.filter((z) => !structure.includes(z));
  const levels = other.filter(
    (z) => z.high === z.low || z.name === "ORB" || z.name === "PDH / PDL",
  );
  for (const z of [
    ...other.filter((z) => !levels.includes(z)).slice(-20),
    ...levels.slice(-15),
    ...structure,
  ]) {
    const color = zoneColor(z.name);
    if (z.name === "ORB" || z.name === "PDH / PDL") {
      line(z.name === "ORB" ? "ORB H" : "PDH", z.from, z.to, z.high, color);
      line(z.name === "ORB" ? "ORB L" : "PDL", z.from, z.to, z.low, color);
      continue;
    }
    if (z.high === z.low) {
      line(z.name, z.from, z.to, z.high, color);
      continue;
    }
    if (z.to > z.from)
      marks.push({
        shape: "rectangle",
        text: z.name,
        color,
        points: [
          { time: z.from, price: z.low },
          { time: z.to, price: z.high },
        ],
        direction: z.side === -1 ? "bearish" : "bullish",
      });
    label(z.name + (z.state ? " · " + z.state : ""), z.to, z.high, color);
  }
  const step = req.settings.primary * 60;
  const signals = run.signals.filter((v) => v.confirmed > dayOpen(last.time));
  for (const s of req.toolbar
    ? toolbarSignals(signals, run.today, !!req.showHistory)
    : signals.slice(-5)) {
    const t = s.confirmed - step;
    const outcome = signalOutcome(s, run.today);
    const invalid =
      outcome &&
      (s.side === 1 ? outcome.low <= s.stop : outcome.high >= s.stop);
    const end = Math.max(t, Math.min(last.time, outcome?.time ?? last.time));
    const name = (chartOnly ? "Chart-only ref · " : "") + s.strategy;
    marks.push({
      shape: s.side === 1 ? "arrow_up" : "arrow_down",
      text: name + (s.side === 1 ? " Long" : " Short"),
      points: [{ time: t, price: s.entry }],
      color: s.side === 1 ? palette.support : palette.resistance,
      hideText: req.toolbar || undefined,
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
    );
    line(chartOnly ? "Ref SL" : "SL", t, end, s.stop, palette.stop);
    line(chartOnly ? "Ref target" : "Target", t, end, s.target, palette.target);
    if (s.t1 !== undefined)
      line(chartOnly ? "Ref T1" : "T1", t, end, s.t1, palette.target);
    if (invalid) label("Invalidated", end, s.stop, palette.stop);
  }
  return req.toolbar ? compactMarks(marks, run.bars, step, view) : marks;
}
// The chart owns the time/price transform. Keep these IDs separate from user drawings.
async function overlay(
  capture: Capture,
  tab: string | undefined,
  marks: Mark[],
  symbol?: string,
  minutes?: number,
  layer: "research" | "structure" = "research",
) {
  const current = await capture.verify();
  if (current.source !== "angel-one" || current.current.tab.id !== tab)
    throw Error("Chart tab changed.");
  const script =
    "(async (access,sync,marks,symbol,resolution,layer)=>{const {chart}=access();return sync(layer,access,marks,symbol??chart.symbol(),resolution??chart.resolution())})";
  await current.wc.executeJavaScript(
    script +
      "(" +
      chartAccess.toString() +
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
    const marks: Mark[] = marketStructure(today, asOf, step).flatMap((z) => {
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
        text: z.name + (z.high !== z.low ? " · " + z.state : ""),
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
        if (!report.visible || angel.view.to < (bars.at(-1)?.time ?? 0))
          throw Error("Latest bars outside view. Use Latest candles.");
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
      report.candidates =
        historical || report.chartOnly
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
  const liveReports = reports.filter((r) => !r.chartOnly);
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
      r?.run && req.draw ? drawings(r.run, req, !!r.chartOnly, angel.view) : [];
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
  for (const r of reports) if (r.chartOnly && r.run) r.run.signals = [];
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
