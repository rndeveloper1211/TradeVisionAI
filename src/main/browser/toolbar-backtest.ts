import type { Capture } from "../capture/capture";
import { dayOpen } from "../../shared/chart-strategies";
import type {
  ChartBacktestRequest,
  Request,
} from "../../shared/research/request";
import {
  backtestBatches,
  backtestRange,
  dateOpen,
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
import { chartWindow, type Mark } from "./five-minute-patterns";
import { chartAccess } from "./daily-levels";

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

type ChartAnchor = Awaited<ReturnType<Capture["verify"]>>;
type Identity = { symbol: string; resolution: string; description: string };

async function activeIdentity(
  capture: Capture,
  anchor: ChartAnchor,
): Promise<Identity> {
  const samePage = (v: ChartAnchor) =>
    v.source === "angel-one" &&
    v.current.tab.id === anchor.current.tab.id &&
    v.wc === anchor.wc &&
    v.url === anchor.url;
  const active = await capture.verify(undefined, true, false, true);
  if (!samePage(active))
    throw Error("Chart changed during backtest. Retry on a single chart.");
  const raw = await active.wc.executeJavaScript(
    "((access,read)=>{const view=read(access);const {chart}=access();return {symbol:view.symbol,resolution:view.resolution,description:chart.symbolExt()?.description??''}})(" +
      chartAccess.toString() +
      "," +
      chartWindow.toString() +
      ")",
  );
  const after = await capture.verify(undefined, true, false, true);
  // Capture versions also change on a layout/region reset. Require a stable
  // identity probe, but do not equate a harmless reset between batches with
  // a different instrument. Every candle read has its own version guard.
  if (!samePage(after) || active.version !== after.version)
    throw Error("Chart changed during backtest. Retry on a single chart.");
  if (
    typeof raw?.symbol !== "string" ||
    !raw.symbol ||
    !["1", "5"].includes(raw.resolution) ||
    typeof raw.description !== "string"
  )
    throw Error("Select a regular 1m or 5m chart.");
  return {
    symbol: raw.symbol,
    resolution: raw.resolution,
    description: raw.description,
  };
}

export async function runChartBacktest(
  req: ChartBacktestRequest,
  capture: Capture,
): Promise<BacktestReport | undefined> {
  // An explicit chart request, isolated from scanners, alerts and daily selection.
  const chart = await capture.verify(undefined, true, false, true);
  if (chart.current.tab.id !== req.tab || chart.source !== "angel-one")
    throw Error("Open the selected Angel One chart.");
  try {
    await overlay(capture, req.tab, [], undefined, undefined, "backtest");
    if (req.clear) return;
    const now = Date.now() / 1000;
    const batches = backtestBatches(req.from, req.to, now);
    if (dateOpen(req.from) >= now)
      throw Error("The requested session has not started.");
    if (!req.layers.length) throw Error("Select at least one entry strategy.");
    const identity = await activeIdentity(capture, chart);
    const ensureSame = async () => {
      const current = await activeIdentity(capture, chart);
      if (
        current.symbol !== identity.symbol ||
        current.resolution !== identity.resolution
      )
        throw Error(
          "Instrument or timeframe changed during backtest. No mixed-chart report was produced.",
        );
    };
    const report: BacktestReport = {
      symbol: identity.symbol,
      instrument: identity.description || identity.symbol,
      resolution: identity.resolution,
      from: req.from,
      to: req.to,
      coverage: [],
      trades: [],
      stats: [],
      markers: 0,
    };
    let lastPlan: { report: BacktestReport; marks: Mark[] } | undefined;
    let lastSeries: Series | undefined;
    // Sequential navigation; every batch retains the reader's six-day warm-up,
    // candle caps and independent reconciliation. Count only selected dates.
    for (const [i, batch] of batches.entries()) {
      const last = i === batches.length - 1;
      const range = backtestRange(batch.from, batch.to, now);
      await ensureSame();
      let series: Series;
      try {
        series = await readVerifiedChart(
          capture,
          null,
          false,
          true,
          range,
          true,
        );
      } catch (error) {
        if (batches.length === 1) throw error;
        // A chart/identity change aborts rather than merging unrelated histories.
        await ensureSame();
        for (let open = range.from; open < range.to; open += DAY) {
          report.coverage.push({
            date: sessionDate(open),
            status:
              open + SESSION > now - 2
                ? "unfinished"
                : [0, 6].includes(new Date(open * 1000).getUTCDay())
                  ? "weekend"
                  : "read-error",
          });
        }
        continue;
      }
      if (
        series.tab !== req.tab ||
        series.symbol !== identity.symbol ||
        series.view.resolution !== identity.resolution
      )
        throw Error(
          "Chart changed during backtest. No mixed-chart report was produced.",
        );
      await ensureSame();
      // Long reports draw only the final batch to bound native shape creation.
      const plan = backtestPlan(
        { ...req, ...batch, draw: req.draw && last },
        series,
      );
      report.coverage.push(...plan.report.coverage);
      report.trades.push(...plan.report.trades);
      if (last) {
        lastPlan = plan;
        lastSeries = series;
      }
    }
    report.stats = summarizeTrades(report.trades, req.layers);
    report.markerIssue = lastPlan?.report.markerIssue;
    if (lastPlan?.marks.length && lastSeries) {
      try {
        if (Date.now() / 1000 - lastSeries.asOf > 35)
          throw Error("Backtest snapshot expired before drawing.");
        await overlay(
          capture,
          req.tab,
          lastPlan.marks,
          lastSeries.symbol,
          Number(lastSeries.view.resolution),
          "backtest",
          lastSeries.view,
        );
        report.markers = lastPlan.marks.length;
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
    if (req.draw && batches.length > 1) {
      const last = batches.at(-1)!;
      const note = report.markers
        ? `Chart markings cover only the final batch (${last.from} → ${last.to}); the report covers all verified dates.`
        : "No final-batch markings were drawn. Select a shorter date range to plot its outcomes.";
      report.markerIssue = [report.markerIssue, note].filter(Boolean).join(" ");
    }
    return report;
  } catch (error) {
    await overlay(capture, req.tab, [], undefined, undefined, "backtest").catch(
      () => undefined,
    );
    throw error;
  }
}
