import type { Capture } from "../capture/capture";
import { dayOpen } from "../../shared/chart-strategies";
import {
  backtestRange,
  dateOpen,
  sessionDate,
  tradeStrategies,
} from "../../shared/research/toolbar-backtest";
import type { BacktestReport } from "../../shared/research/toolbar-backtest";
import type {
  ChartBacktestRequest,
  ToolbarLayer,
} from "../../shared/research/request";
import { readVerifiedChart, identifyIndex } from "./angel-series";
import { backtestPlan } from "./toolbar-backtest";
import { viewportPlan } from "./viewport-history";
import { overlay } from "./research";
import { chartAccess } from "./daily-levels";
import { chartWindow } from "./five-minute-patterns";
import { isAngelChart } from "../launch";

const DAY = 86400;
type Series = Awaited<ReturnType<typeof readVerifiedChart>>;
type Check = {
  name: string;
  status: "PASS" | "PARTIAL" | "FAIL" | "SKIPPED";
  detail: string;
};
export type AngelVerification = {
  status: "PASS" | "PARTIAL" | "FAIL";
  range: { from: string; to: string };
  instrument?: string;
  resolution?: string;
  coverage?: BacktestReport["coverage"];
  strategies?: BacktestReport["stats"];
  checks: Check[];
};

// Short bounded range; only completed regular IST weekdays are requested.
// Holidays are not inferred from an empty response.
export function recentCompletedRange(now: number) {
  let end = dayOpen(now);
  if (now < end + 22502) end -= DAY;
  while ([0, 6].includes(new Date(end * 1000).getUTCDay())) end -= DAY;
  return { from: sessionDate(end - 6 * DAY), to: sessionDate(end) };
}

const layers: ToolbarLayer[] = [
  "levels",
  "orb",
  "fvg",
  "bigbar",
  "sweep",
  "scalp",
  "structure",
];

export function planAngelVerification(
  series: Series,
  range: { from: string; to: string },
  stopPoints: number,
) {
  const req: ChartBacktestRequest = {
    type: "chartBacktest",
    tab: series.tab,
    ...range,
    layers: tradeStrategies.map(([layer]) => layer),
    draw: false,
    stopPoints,
  };
  const { report } = backtestPlan(req, series);
  const verified = report.coverage.filter((day) => day.status === "verified");
  const excluded = report.coverage.filter(
    (day) => !["verified", "weekend"].includes(day.status),
  );
  // Use the latest verified date with a setup, otherwise the latest verified date.
  // One day limits real native drawing calls without hiding incomplete week coverage.
  const activeDates = new Set(
    report.trades.map((t) => sessionDate(t.confirmed - 1)),
  );
  const chosen =
    verified.filter((day) => activeDates.has(day.date)).at(-1) ??
    verified.at(-1);
  if (!chosen)
    return {
      report,
      verified,
      excluded,
      marks: [],
      outcomeMarks: 0,
      referenceMarks: 0,
      targetMarks: 0,
      stopMarks: 0,
    };
  const day = dateOpen(chosen.date);
  const view = { ...series.view, from: day, to: day + 22500 };
  const history = viewportPlan(
    {
      type: "chartHistory",
      tab: series.tab,
      layers,
      includeHistory: true,
      showAllSetups: false,
      stopPoints,
    },
    { ...series, view },
  );
  const backtest = backtestPlan(
    { ...req, from: chosen.date, to: chosen.date, draw: true },
    series,
  );
  // Prefer the outcome layer's own exact entry/exit annotations rather than
  // duplicated historical summary labels. All shapes still use owned native marks.
  const references = history.marks.filter(
    (mark) =>
      !/(?:TARGET HIT|SL HIT|AMBIGUOUS|TIME EXIT|NO ENTRY|ACTIVE|DATA MISSING)$/.test(
        mark.text,
      ) && !mark.shape.startsWith("arrow_"),
  );
  const outcomes = [...backtest.marks];
  // If the selected day has only one exit type, sample the other exit type
  // from another actual matched date (never manufacture a target or stop).
  for (const [kind, suffix] of [
    ["target", "TARGET HIT"],
    ["stop", "SL HIT"],
  ] as const) {
    if (outcomes.some((m) => m.shape === "text" && m.text.endsWith(suffix)))
      continue;
    const trade = report.trades.filter((t) => t.outcome === kind).at(-1);
    if (!trade) continue;
    const date = sessionDate(trade.confirmed - 1);
    if (date === chosen.date) continue;
    const other = backtestPlan(
      { ...req, from: date, to: date, draw: true },
      series,
    );
    const sample = other.marks.find(
      (m) => m.shape === "text" && m.text.endsWith(suffix),
    );
    if (sample) outcomes.push(sample);
  }
  return {
    report,
    verified,
    excluded,
    marks: [...references, ...outcomes],
    outcomeMarks: outcomes.filter((m) => m.shape === "text").length,
    referenceMarks: references.length,
    targetMarks: outcomes.filter(
      (m) => m.shape === "text" && m.text.endsWith("TARGET HIT"),
    ).length,
    stopMarks: outcomes.filter(
      (m) => m.shape === "text" && m.text.endsWith("SL HIT"),
    ).length,
  };
}

export async function readyAngelChart(capture: Capture) {
  const v = await capture.verify();
  if (
    v.source !== "angel-one" ||
    v.current.adapter.fixture ||
    !isAngelChart(v.url)
  )
    return false;
  const raw: unknown = await v.wc.executeJavaScript(
    "((access,read)=>{const view=read(access);const {chart}=access();return {resolution:view.resolution,description:chart.symbolExt()?.description??''}})(" +
      chartAccess.toString() +
      "," +
      chartWindow.toString() +
      ")",
  );
  if (
    !raw ||
    typeof raw !== "object" ||
    !("resolution" in raw) ||
    !("description" in raw) ||
    typeof raw.description !== "string" ||
    !["1", "5"].includes(String(raw.resolution))
  )
    return false;
  identifyIndex(raw.description); // reject options, futures and unknown instruments
  return true;
}

// Actual network-backed test, triggered only by the explicit local launcher.
// No scanner, IND token, daily lock, order API or CDP/debugging server.
export async function verifyAngel(
  capture: Capture,
  stopPoints: number,
  now = Math.floor(Date.now() / 1000),
): Promise<AngelVerification> {
  const range = recentCompletedRange(now);
  const output: AngelVerification = { status: "FAIL", range, checks: [] };
  const add = (name: string, status: Check["status"], detail: string) =>
    output.checks.push({ name, status, detail });
  let series: Series | undefined;
  let attemptedDrawing = false;
  try {
    const v = await capture.verify();
    if (
      v.source !== "angel-one" ||
      v.current.adapter.fixture ||
      !isAngelChart(v.url)
    ) {
      add(
        "Real chart",
        "FAIL",
        "Open the real logged-in Angel One TradeOne chart.",
      );
      return output;
    }
    add(
      "Real chart",
      "PASS",
      "Verified active Angel One HTTPS chart; no fixture profile.",
    );
    try {
      series = await readVerifiedChart(
        capture,
        null,
        false,
        true,
        backtestRange(range.from, range.to, now),
      );
      if (series.tab !== v.current.tab.id) throw Error("changed");
      output.instrument = identifyIndex(series.description);
      output.resolution = series.view.resolution;
      if (!["1", "5"].includes(series.view.resolution))
        throw Error("timeframe");
    } catch {
      add(
        "Closed OHLC / broker history",
        "FAIL",
        "Could not read a stable, supported 1m/5m spot chart and independent broker history. Retry with chart visible.",
      );
      return output;
    }
    const plan = planAngelVerification(series, range, stopPoints);
    output.coverage = plan.report.coverage;
    output.strategies = plan.report.stats;
    if (!plan.verified.length) {
      add(
        "OHLC reconciliation",
        "FAIL",
        "No complete session matches the Angel chart export and broker history. No backtest or drawings verified.",
      );
      return output;
    }
    add(
      "OHLC reconciliation",
      plan.excluded.length ? "PARTIAL" : "PASS",
      plan.verified.length +
        " matched sessions; " +
        plan.excluded.length +
        " excluded non-weekend dates (missing, incomplete, mismatch or possible holiday).",
    );
    const report = plan.report;
    const setups = report.stats.reduce((n, s) => n + s.setups, 0);
    if (
      tradeStrategies.some(([, name]) => !report.stats.some((s) => s.strategy === name)) ||
      setups !== report.trades.length ||
      report.stats.some((s) => s.active || s.unavailable)
    ) {
      add(
        "Strategy backtest",
        "FAIL",
        "Completed-session strategy statistics did not reconcile.",
      );
      return output;
    }
    add(
      "Strategy backtest",
      "PASS",
      "All five rules evaluated on matched sessions; " + setups + " setups.",
    );
    if (!plan.referenceMarks || !plan.marks.length) {
      add(
        "Native chart drawings",
        "FAIL",
        "No valid native reference geometry to verify.",
      );
      return output;
    }
    try {
      if (Date.now() / 1000 - series.asOf > 35) throw Error("expired");
      attemptedDrawing = true;
      await overlay(
        capture,
        series.tab,
        plan.marks,
        series.symbol,
        Number(series.view.resolution),
        "smoke",
        series.view,
      );
      add(
        "Native chart drawings",
        "PASS",
        plan.referenceMarks +
          " reference shapes and " +
          plan.outcomeMarks +
          " outcome labels passed native time/price round-trip on sampled verified sessions.",
      );
      add(
        "Actual setup outcome labels",
        plan.outcomeMarks ? "PASS" : "SKIPPED",
        plan.outcomeMarks
          ? "Outcome labels verified on the selected matched session."
          : "No actual setup found on the available session; no signal invented.",
      );
      add(
        "Target hit marking",
        plan.targetMarks ? "PASS" : "SKIPPED",
        plan.targetMarks
          ? "Actual target-hit label round-tripped."
          : "No target-hit label available in the sampled verified history.",
      );
      add(
        "Stop loss hit marking",
        plan.stopMarks ? "PASS" : "SKIPPED",
        plan.stopMarks
          ? "Actual stop-hit label round-tripped."
          : "No stop-hit label available in the sampled verified history.",
      );
    } catch {
      add(
        "Native chart drawings",
        "FAIL",
        "Native chart rejected a shape or could not round-trip its actual coordinates.",
      );
    }
  } catch {
    add(
      "Real-chart verification",
      "FAIL",
      "Chart unavailable or changed during verification. No credentials or raw broker response logged.",
    );
  } finally {
    if (attemptedDrawing && series) {
      try {
        await overlay(capture, series.tab, [], undefined, undefined, "smoke");
        add(
          "Temporary drawing cleanup",
          "PASS",
          "Only verification-owned drawings cleared.",
        );
      } catch {
        add(
          "Temporary drawing cleanup",
          "FAIL",
          "Chart changed; reload the chart to discard non-saved verification marks.",
        );
      }
    }
  }
  output.status = output.checks.some((c) => c.status === "FAIL")
    ? "FAIL"
    : output.checks.some((c) => c.status !== "PASS")
      ? "PARTIAL"
      : "PASS";
  return output;
}
