import type { Capture } from "../capture/capture";
import {
  drawOrbWeeks,
  legacyOrbWeeklyTrades,
  orbProWeeklyTrades,
  summarizeOrbWeeks,
} from "../../shared/research/orb-weekly";
import { dayOpen } from "../../shared/chart-strategies";
import { restrictFlashBacktest, type ChartBacktestRequest, type Request } from "../../shared/research/request";
import {
  backtestBatches,
  backtestRange,
  dateOpen,
  outcomeText,
  sessionDate,
  settleSetup,
  summarizeTrades,
  type BacktestReport,
  type BacktestTrade,
  type Coverage,
} from "../../shared/research/toolbar-backtest";
import { defaults } from "../../shared/research/config";
import { modules } from "../../shared/research/engine";
import { identifyIndex, readVerifiedChart } from "./angel-series";
import type { IndexScanner } from "../indices/scanner";
import { frame } from "../../shared/research/chart-structure";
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
import {
  drawSignal,
  mergeFilterStats,
  runBigBarEmaStrategy,
  summarizeBigBarEmaBacktest,
  type BigBarEmaSignal,
} from "../../shared/research/big-bar-ema";
import {
  drawOrbProSignal,
  runOrbProStrategy,
  summarizeOrbProBacktest,
  type OrbProRangeInfo,
  type OrbProSignal,
} from "../../shared/research/orb-pro";
import { traceStep, type BacktestTrace } from "./backtest-trace";

type Series = Awaited<ReturnType<typeof readVerifiedChart>>;
const SESSION = 22500;
const DAY = 86400;
const MAX_MARKS = 1200;

export function backtestPlan(
  request: ChartBacktestRequest,
  series: Series,
): { report: BacktestReport; marks: Mark[] } {
  const req = restrictFlashBacktest(request);
  const range = backtestRange(req.from, req.to, series.asOf);
  const resolution = Number(series.view.resolution);
  if (resolution !== 1 && resolution !== 5)
    throw Error("Select a regular 1m or 5m chart.");
  if (!req.layers.length)
    throw Error(req.flashHistory ? "INDmoney Flash supports 15m ORB only." : "Select at least one entry strategy.");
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
  const bigBarEmaSignals: BigBarEmaSignal[] | undefined =
    req.layers.includes("bigbar") && req.bigBarEma?.enabled ? [] : undefined;
  let bigBarEmaFilterStats: Record<string, number> = {};
  const orbProSignals: OrbProSignal[] | undefined =
    req.layers.includes("orb") && req.orbPro?.enabled ? [] : undefined;
  const orbProRanges: OrbProRangeInfo[] | undefined = orbProSignals
    ? []
    : undefined;
  let orbProFilterStats: Record<string, number> = {};
  const marks: Mark[] = [];
  const historical: Request = {
    type: "research",
    mode: req.flashHistory ? "INDmoney" : "Angel One",
    follow: true,
    indices: ["NIFTY 50"],
    selected: [modules[0]!.name],
    settings: { ...defaults, primary: resolution },
    precisionSweep: req.precisionSweep,
    confirmOrb: req.confirmOrb,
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
    const sessionBars = prefix(verified, open, 6);
    const run = toolbarRun(
      sessionBars,
      open,
      historical,
      series.symbol,
    );
    if (bigBarEmaSignals && req.bigBarEma) {
      const emaResult = runBigBarEmaStrategy(
        sessionBars,
        step,
        req.bigBarEma,
      );
      const daySignals = emaResult.signals.filter((s) => s.day === open);
      bigBarEmaSignals.push(...daySignals);
      const dayFilters: Record<string, number> = {};
      for (const s of emaResult.setups) {
        if (s.day === open && s.filterKey) {
          dayFilters[s.filterKey] = (dayFilters[s.filterKey] ?? 0) + 1;
        }
      }
      bigBarEmaFilterStats = mergeFilterStats(
        bigBarEmaFilterStats,
        dayFilters,
      );
      for (const s of daySignals) {
        trades.push({
          strategy: "Big Bar",
          confirmed: s.confirmed,
          side: s.side,
          entry: s.entry,
          stop: s.stop,
          target: s.target,
          outcome: s.settlement.outcome,
          barTime: s.settlement.exitTime,
          exit: s.settlement.exitPrice,
          points: s.settlement.points,
        });
        if (req.draw) {
          marks.push(...drawSignal(s, bars.at(-1)!.time, step));
        }
      }
    }
    if (orbProSignals && req.orbPro) {
      const orbResult = runOrbProStrategy(sessionBars, step, req.orbPro);
      const daySignals = orbResult.signals.filter((s) => s.day === open);
      const dayRanges = orbResult.ranges.filter((r) => r.day === open);
      orbProSignals.push(...daySignals);
      orbProRanges?.push(...dayRanges);
      orbProFilterStats = mergeFilterStats(
        orbProFilterStats,
        orbResult.filterStatsByDay[open],
      );
      for (const s of daySignals) {
        trades.push({
          strategy: s.strategy,
          confirmed: s.confirmed,
          side: s.side,
          entry: s.entry,
          stop: s.stop,
          target: s.target,
          outcome: s.settlement.outcome,
          barTime: s.settlement.exitTime,
          exit: s.settlement.exitPrice,
          points: s.settlement.points,
        });
        if (req.draw) {
          marks.push(...drawOrbProSignal(s, bars.at(-1)!.time));
        }
      }
    }
    for (const s of run.signals) {
      const group = signalLayer(s.strategy);
      if (
        !group || !req.layers.some((key) => key === group) ||
        dayOpen(s.confirmed - 1) !== open ||
        (bigBarEmaSignals && s.strategy === "Big Bar") ||
        (orbProSignals &&
          (s.strategy === "15m ORB" || s.strategy === "15m ORB Reversal"))
      )
        continue;
      // Index R:R is a backtest-only override; never mutate toolbar signals.
      const target =
        req.mode === "index" && req.risk
          ? Math.round(
              (s.entry +
                s.side * Math.abs(s.entry - s.stop) * req.risk.rewardRisk) *
                100,
            ) / 100
          : s.target;
      const result = settleSetup({ ...s, target }, bars, step, open + SESSION);
      const trade: BacktestTrade = {
        strategy: s.strategy,
        confirmed: s.confirmed,
        side: s.side,
        entry: s.entry,
        stop: s.stop,
        target,
        ...(req.mode === "option-premium"
          ? {
              signalSpot: bars.find((b) => b.time === s.confirmed - step)
                ?.close,
            }
          : {}),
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
    ...(bigBarEmaSignals
      ? {
          bigBarEmaSignals,
          bigBarEmaSummary: summarizeBigBarEmaBacktest(
            bigBarEmaSignals,
            bigBarEmaFilterStats,
          ),
        }
      : {}),
    ...(orbProSignals
      ? {
          orbProSignals,
          orbProRanges,
          orbProSummary: summarizeOrbProBacktest(
            orbProSignals,
            orbProFilterStats,
          ),
        }
      : {}),
    trades,
    markers: 0,
    ...(req.risk ? { risk: req.risk } : {}),
  };
  if (!series.reference)
    report.markerIssue = req.flashHistory
      ? "Flash history unavailable. Check the source or connect INDstocks REST."
      : "Angel broker history unavailable; no sessions can be verified.";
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
    v.source === anchor.source &&
    v.current.tab.id === anchor.current.tab.id &&
    v.wc === anchor.wc &&
    v.url === anchor.url;
  const active = await capture.verify(undefined, true, false, true);
  if (!samePage(active))
    throw Error("Chart changed during backtest. Retry on a single chart.");
  const raw = await active.wc.executeJavaScript(
    "((access,read)=>{const view=read(access);const {chart}=access();return {symbol:view.symbol,resolution:view.resolution,description:chart.symbolExt()?.description??''}})(" +
      "(()=>(" +
      chartAccess.toString() +
      ")(true," +
      (anchor.source === "ind-flash") +
      "))" +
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

export async function flashReference(
  scanner: Pick<IndexScanner, "researchHistory">,
  instrument: string,
  resolution: number,
  range: { from: number; to: number },
  now: number,
) {
  const index = identifyIndex(instrument);
  const minutes: Series["bars"] = [];
  const until = Math.min(range.to, now - 2);
  for (let from = range.from - 6 * DAY; from < until; from += 7 * DAY) {
    const to = Math.min(from + 6 * DAY + SESSION, until);
    const data = await scanner.researchHistory([index], now, { from, to },true);
    minutes.push(
      ...(data.get(index) ?? []).filter(
        (b) => b.time >= from && b.time + 60 <= to,
      ),
    );
  }
  return frame(minutes, 1, resolution);
}

export async function runChartBacktest(
  request: ChartBacktestRequest,
  capture: Capture,
  trace: BacktestTrace = () => {},
  scanner?: Pick<IndexScanner, "researchHistory">,
): Promise<BacktestReport | undefined> {
  const req = restrictFlashBacktest(request);
  const flash = !!req.flashHistory;
  // Numeric history still requires the verified chart safety and identity
  // gates. Report-only requests never clear, create or mutate chart shapes.
  const chart = await traceStep(trace, "chart-safety", async () => {
    const current = await capture.verify(undefined, true, false, true);
    if (
      current.current.tab.id !== req.tab ||
      current.source !== (flash ? "ind-flash" : "angel-one")
    )
      throw Error(
        flash
          ? "Open the selected INDmoney Flash chart."
          : "Open the selected Angel One chart.",
      );
    return current;
  });
  const clear = () =>
    traceStep(trace, "clear-markings", () =>
      overlay(
        capture,
        req.tab,
        [],
        undefined,
        undefined,
        "backtest",
        undefined,
        flash,
      ),
    );
  if (req.clear) {
    await clear();
    return;
  }
  const now = Date.now() / 1000;
  const batches = await traceStep(trace, "request", () => {
    const ranges = backtestBatches(req.from, req.to, now);
    if (dateOpen(req.from) >= now)
      throw Error("The requested session has not started.");
    if (!req.layers.length)
    throw Error(req.flashHistory ? "INDmoney Flash supports 15m ORB only." : "Select at least one entry strategy.");
    return ranges;
  });
  const identity = await traceStep(trace, "identity", () =>
    activeIdentity(capture, chart),
  );
  if (flash) identifyIndex(identity.description || identity.symbol);
  const ensureSame = (batch?: { from: string; to: string }) =>
    traceStep(
      trace,
      "identity",
      async () => {
        const current = await activeIdentity(capture, chart);
        if (
          current.symbol !== identity.symbol ||
          current.description !== identity.description ||
          current.resolution !== identity.resolution
        )
          throw Error(
            "Instrument or timeframe changed during backtest. No mixed-chart report was produced.",
          );
      },
      batch,
    );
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
    ...(req.risk ? { risk: req.risk } : {}),
  };
  let lastPlan: { report: BacktestReport; marks: Mark[] } | undefined;
  let lastSeries: Series | undefined;
  const markerIssues: string[] = [];
  const note = (message?: string) => {
    if (message) markerIssues.push(message);
  };
  if (req.draw) {
    try {
      await clear();
    } catch {
      note(
        "Previous backtest markings could not be cleared; report calculation continues independently.",
      );
    }
  }
  try {
    for (const [i, batch] of batches.entries()) {
      const last = i === batches.length - 1;
      const range = backtestRange(batch.from, batch.to, now);
      await ensureSame(batch);
      let series: Series;
      try {
        series = await traceStep(
          trace,
          "history-read",
          async () => {
            const data = await readVerifiedChart(
              capture,
              null,
              false,
              true,
              range,
              true,
              req.flashHistory,
            );
            if (req.flashHistory === "indstocks") {
              if (!scanner)
                throw Error("INDstocks history service unavailable.");
              data.reference = await flashReference(
                scanner,
                identity.description || identity.symbol,
                Number(identity.resolution),
                range,
                data.asOf,
              );
            }
            return data;
          },
          batch,
          (data) => ({
            chartCandles: data.bars.length,
            brokerCandles: data.reference?.length,
            referenceAvailable: data.reference !== undefined,
          }),
        );
      } catch (error) {
        if (batches.length === 1) throw error;
        await ensureSame(batch);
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
      await traceStep(
        trace,
        "identity",
        () => {
          if (
            series.tab !== req.tab ||
            series.description !== identity.description ||
            series.symbol !== identity.symbol ||
            series.view.resolution !== identity.resolution
          )
            throw Error(
              "Chart changed during backtest. No mixed-chart report was produced.",
            );
        },
        batch,
      );
      await ensureSame(batch);
      const plan = await traceStep(
        trace,
        "reconciliation",
        () =>
          backtestPlan({ ...req, ...batch, draw: req.draw && last }, series),
        batch,
        (plan) => ({
          verifiedSessions: plan.report.coverage.filter(
            (d) => d.status === "verified",
          ).length,
          incompleteSessions: plan.report.coverage.filter(
            (d) => d.status === "incomplete",
          ).length,
          mismatchSessions: plan.report.coverage.filter(
            (d) => d.status === "mismatch",
          ).length,
          noDataSessions: plan.report.coverage.filter(
            (d) => d.status === "no-data",
          ).length,
          trades: plan.report.trades.length,
        }),
      );
      report.coverage.push(...plan.report.coverage);
      report.trades.push(...plan.report.trades);
      if (plan.report.bigBarEmaSignals) {
        (report.bigBarEmaSignals ??= []).push(...plan.report.bigBarEmaSignals);
        const mergedFilters = mergeFilterStats(
          report.bigBarEmaSummary?.filterStats,
          plan.report.bigBarEmaSummary?.filterStats,
        );
        report.bigBarEmaSummary = summarizeBigBarEmaBacktest(
          report.bigBarEmaSignals,
          mergedFilters,
        );
      }
      if (plan.report.orbProSignals) {
        (report.orbProSignals ??= []).push(...plan.report.orbProSignals);
        if (plan.report.orbProRanges)
          (report.orbProRanges ??= []).push(...plan.report.orbProRanges);
        const mergedFilters = mergeFilterStats(
          report.orbProSummary?.filterStats,
          plan.report.orbProSummary?.filterStats,
        );
        report.orbProSummary = summarizeOrbProBacktest(
          report.orbProSignals,
          mergedFilters,
        );
      }
      if (last) {
        lastPlan = plan;
        lastSeries = series;
      }
    }
    report.stats = summarizeTrades(report.trades, req.layers);
    note(lastPlan?.report.markerIssue);
    if (flash && req.draw && lastPlan && lastSeries && req.orbPro?.showWeeklyOnChart !== false &&
        lastPlan.report.markerIssue === undefined) {
      const days = report.coverage.filter((day) => day.status === "verified").map((day) => dateOpen(day.date));
      const trades = report.orbProSignals
        ? orbProWeeklyTrades(report.orbProSignals)
        : legacyOrbWeeklyTrades(report.trades);
      const { from, to } = lastSeries.view;
      const visibleBars = lastSeries.bars.filter((bar) => bar.time >= from && bar.time <= to);
      const weeklyMarks = drawOrbWeeks(summarizeOrbWeeks(days, trades), visibleBars, true);
      lastPlan.marks.push(...weeklyMarks.slice(0, Math.max(0, MAX_MARKS - lastPlan.marks.length)));
    }
    if (lastPlan?.marks.length && lastSeries) {
      const plan = lastPlan,
        series = lastSeries;
      try {
        await traceStep(
          trace,
          "plot-markings",
          async () => {
            if (Date.now() / 1000 - series.asOf > 35)
              throw Error("Backtest snapshot expired before drawing.");
            await overlay(
              capture,
              req.tab,
              plan.marks,
              series.symbol,
              Number(series.view.resolution),
              "backtest",
              series.view,
              flash,
            );
            report.markers = plan.marks.length;
          },
          batches.at(-1),
          () => ({ markers: report.markers }),
        );
      } catch {
        await clear().catch(() => undefined);
        note(
          "Results calculated; chart markings could not be verified. Reload the selected date range and retry.",
        );
      }
    }
    if (req.draw && batches.length > 1) {
      const last = batches.at(-1)!;
      note(
        report.markers
          ? `Chart markings cover only the final batch (${last.from} → ${last.to}); the report covers all verified dates.`
          : "No final-batch markings were drawn. Select a shorter date range to plot its outcomes.",
      );
    }
    if (markerIssues.length) report.markerIssue = markerIssues.join(" ");
    return report;
  } catch (error) {
    if (req.draw) await clear().catch(() => undefined);
    throw error;
  }
}
