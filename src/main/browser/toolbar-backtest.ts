import type { Capture } from "../capture/capture";
import { dayOpen } from "../../shared/chart-strategies";
import type {
  ChartBacktestRequest,
  Request,
} from "../../shared/research/request";
import {
  backtestRange,
  outcomeText,
  sessionDate,
  settleSetup,
  summarizeTrades,
  tradeStrategies,
  type BacktestReport,
  type BacktestTrade,
  type Coverage,
} from "../../shared/research/toolbar-backtest";
import { defaults } from "../../shared/research/config";
import { modules } from "../../shared/research/engine";
import { readVerifiedChart } from "./angel-series";
import {
  bySession,
  prefix,
  reconciledSession,
  sessionCloses,
  toolbarRun,
} from "./viewport-history";
import { palette, signalLayer } from "./chart-presentation";
import { overlay } from "./research";
import type { Mark } from "./five-minute-patterns";

type Series = Awaited<ReturnType<typeof readVerifiedChart>>;
const SESSION = 22500;
const DAY = 86400;
const MAX_MARKS = 1200;

export function backtestPlan(
  req: ChartBacktestRequest,
  series: Series,
): { report: BacktestReport; marks: Mark[] } {
  const range = backtestRange(req.from, req.to, series.asOf);
  const resolution = Number(series.view.resolution);
  if (resolution !== 1 && resolution !== 5)
    throw Error("Select a regular 1m or 5m chart.");
  if (!req.layers.length) throw Error("Select at least one entry strategy.");
  const step = resolution * 60,
    asOf = series.asOf - 2;
  const chart = bySession(series.bars),
    remote = bySession(series.reference ?? []);
  const verified = new Map<number, Series["bars"]>();
  for (const [open, bars] of chart) {
    if (
      open + SESSION <= asOf &&
      reconciledSession(bars, remote.get(open) ?? [], open, asOf, step)
    )
      verified.set(open, bars);
  }
  const coverage: Coverage[] = [];
  const trades: BacktestTrade[] = [];
  const marks: Mark[] = [];
  const historical: Request = {
    type: "research",
    mode: "Angel One",
    follow: true,
    indices: ["NIFTY 50"],
    selected: [modules[0]!.name],
    settings: { ...defaults, primary: resolution },
    toolbar: true,
    draw: false,
    paper: false,
    layers: req.layers,
    stopPoints: req.stopPoints,
  };
  for (let open = range.from; open < range.to; open += DAY) {
    const date = sessionDate(open);
    const bars = chart.get(open) ?? [],
      reference = remote.get(open) ?? [];
    const weekend = [0, 6].includes(new Date(open * 1000).getUTCDay());
    let status: Coverage["status"];
    if (open + SESSION > asOf) status = "unfinished";
    else if (verified.has(open)) status = "verified";
    else if (!bars.length && !reference.length)
      status = weekend ? "weekend" : "no-data";
    else if (
      !sessionCloses(bars, open, asOf, step) ||
      !sessionCloses(reference, open, asOf, step)
    )
      status = "incomplete";
    else status = "mismatch";
    coverage.push({ date, status });
    if (status !== "verified") continue;
    const run = toolbarRun(
      prefix(verified, open, 6),
      open,
      historical,
      series.symbol,
    );
    for (const s of run.signals) {
      const group = signalLayer(s.strategy);
      if (
        !tradeStrategies.some(
          ([key, name]) =>
            key === group && name === s.strategy && req.layers.includes(key),
        ) ||
        dayOpen(s.confirmed - 1) !== open
      )
        continue;
      const result = settleSetup(s, bars, step, open + SESSION);
      const trade: BacktestTrade = {
        strategy: s.strategy,
        confirmed: s.confirmed,
        side: s.side,
        entry: s.entry,
        stop: s.stop,
        target: s.target,
        ...result,
      };
      trades.push(trade);
      if (!req.draw) continue;
      // Anchor to actual confirmed/exit candle timestamps, never future chart coordinates.
      const confirmed = s.confirmed - step;
      if (result.outcome !== "no-entry" && result.outcome !== "unavailable")
        marks.push({
          group,
          shape: s.side === 1 ? "arrow_up" : "arrow_down",
          text: s.strategy + " · Paper entry",
          hideText: true,
          color: s.side === 1 ? palette.entry : palette.stop,
          points: [{ time: confirmed, price: s.entry }],
        });
      const t = result.barTime ?? confirmed;
      const price =
        result.exit ??
        (result.outcome === "ambiguous"
          ? bars.find((b) => b.time === t)?.close
          : undefined) ??
        s.entry;
      marks.push({
        group,
        shape: "text",
        text: s.strategy + " · " + outcomeText[result.outcome],
        color:
          result.outcome === "target"
            ? palette.target
            : result.outcome === "stop"
              ? palette.stop
              : palette.warning,
        points: [{ time: t, price }],
      });
    }
  }
  const report: BacktestReport = {
    symbol: series.symbol,
    instrument: series.description || series.symbol,
    resolution: series.view.resolution,
    from: req.from,
    to: req.to,
    coverage,
    stats: summarizeTrades(trades, req.layers),
    trades,
    markers: 0,
  };
  if (!series.reference)
    report.markerIssue =
      "Angel broker history unavailable; no sessions can be verified.";
  if (marks.length > MAX_MARKS) {
    report.markerIssue =
      "Too many outcome marks. Select fewer dates or strategies; performance totals are complete for verified dates.";
    return { marks: [], report };
  }
  return { marks, report };
}

export async function runChartBacktest(
  req: ChartBacktestRequest,
  capture: Capture,
): Promise<BacktestReport | undefined> {
  // An explicit chart request, isolated from scanners, alerts and daily selection.
  const chart = await capture.verify();
  if (chart.current.tab.id !== req.tab || chart.source !== "angel-one")
    throw Error("Open the selected Angel One chart.");
  try {
    await overlay(capture, req.tab, [], undefined, undefined, "backtest");
    if (req.clear) return;
    const range = backtestRange(req.from, req.to);
    if (range.from >= Date.now() / 1000)
      throw Error("The requested session has not started.");
    const series = await readVerifiedChart(capture, null, false, true, range);
    if (series.tab !== req.tab) throw Error("Chart tab changed.");
    const { report, marks } = backtestPlan(req, series);
    if (marks.length) {
      try {
        if (Date.now() / 1000 - series.asOf > 35)
          throw Error("Backtest snapshot expired before drawing.");
        await overlay(
          capture,
          req.tab,
          marks,
          series.symbol,
          Number(series.view.resolution),
          "backtest",
          series.view,
        );
        report.markers = marks.length;
      } catch {
        await overlay(
          capture,
          req.tab,
          [],
          undefined,
          undefined,
          "backtest",
        ).catch(() => undefined);
        report.markerIssue =
          "Results calculated; chart markings could not be verified. Reload the selected date range and retry.";
      }
    }
    return report;
  } catch (error) {
    await overlay(capture, req.tab, [], undefined, undefined, "backtest").catch(
      () => undefined,
    );
    throw error;
  }
}
