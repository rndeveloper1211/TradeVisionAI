import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  tradeStrategies,
  outcomeText,
  type BacktestFiles,
  type BacktestFileStatus,
  type BacktestReport,
} from "../../shared/research/toolbar-backtest";
import type { ChartBacktestRequest } from "../../shared/research/request";
import type { BacktestTraceEntry } from "../browser/backtest-trace";
import { defaultBacktestRisk } from "../../shared/research/backtest-risk";

const ist = (ms: number) =>
  new Date(ms + 19_800_000).toISOString().slice(0, 19).replace("T", " ") +
  " IST";
const tradeTime = (seconds?: number) =>
  seconds === undefined ? "" : ist(seconds * 1000);
const marketLabel = (value: string) =>
  /^[\p{L}\p{N} ._:\-()]{1,100}$/u.test(value)
    ? value
    : "Unrecognized market label";

type Cell = string | number | null | undefined;
// Excel/Sheets must not evaluate any broker-supplied string as a formula.
function csvCell(value: Cell) {
  if (value === undefined || value === null) return "";
  if (typeof value === "number")
    return Number.isFinite(value) ? String(value) : "";
  const safe = /^[\s]*[=+\-@\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export function csv(rows: Cell[][]) {
  return (
    "\uFEFF" +
    rows.map((row) => row.map(csvCell).join(",")).join("\r\n") +
    "\r\n"
  );
}

type Attempt = {
  request: ChartBacktestRequest;
  started: number;
  finished: number;
  trace: readonly BacktestTraceEntry[];
  report?: BacktestReport;
};
export function backtestFileStatus(
  report?: BacktestReport,
): BacktestFileStatus {
  if (!report) return "FAILED";
  const coverage = report.premium?.coverage ?? report.coverage;
  const usable =
    coverage.some((d) => d.status === "verified") ||
    report.premium?.trades.some(
      (t) => t.outcome !== "unavailable" && t.outcome !== "active",
    );
  if (!usable) return "NO_VERIFIED_DATA";
  return coverage.some((d) => !["verified", "weekend"].includes(d.status))
    ? "PARTIAL"
    : "COMPLETE";
}

function traceLine(entry: BacktestTraceEntry) {
  const batch = entry.batch
    ? " [" + entry.batch.from + " to " + entry.batch.to + "]"
    : "";
  const counts = entry.counts
    ? Object.entries(entry.counts)
        .filter(([, n]) => n !== undefined)
        .map(([k, n]) => k + "=" + n)
        .join(" ")
    : "";
  const issue = entry.blocker;
  // Only the validated structure from the isolated probe is recorded. Do not
  // copy attributes, page text, raw errors or any broker response into files.
  const boundary = issue?.boundary;
  const classes = issue?.overlay?.className
    .split(" ")
    .filter(
      (token) =>
        /^[a-zA-Z_-][\w-]{0,47}$/.test(token) &&
        !/account|client|customer|user|session|secret|token|email|mobile|phone|\d{5}/i.test(
          token,
        ),
    )
    .slice(0, 4)
    .join(" ");
  const blocker = issue
    ? [
        "blocker=" + issue.reason,
        boundary &&
          `x=${boundary.x} y=${boundary.y} width=${boundary.width} height=${boundary.height} DIP`,
        issue.overlay && "frame=" + issue.overlay.frame,
        issue.overlay && "tag=" + issue.overlay.tag,
        classes && "classes=" + classes,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
  return [
    ist(entry.time),
    entry.stage,
    entry.status + batch,
    entry.failureCode && "code=" + entry.failureCode,
    counts,
    blocker,
  ]
    .filter(Boolean)
    .join(" | ");
}

export async function saveBacktestRun(
  root: string,
  attempt: Attempt,
): Promise<BacktestFiles> {
  const { request, report, trace, started, finished } = attempt;
  const option = request.mode === "option-premium";
  const flashSource =
    request.flashHistory === "indstocks"
      ? "INDmoney Flash chart + INDstocks REST 1-minute candles"
      : "INDmoney Flash chart + Flash history API";
  const status = backtestFileStatus(
    report && (!option || report.premium) ? report : undefined,
  );
  const premium = report?.premium;
  const risk = premium?.risk ?? request.risk ?? defaultBacktestRisk;
  const coverage =
    premium?.coverage ?? (!option ? report?.coverage : undefined) ?? [];
  const verified = coverage.filter((d) => d.status === "verified").length;
  const excluded = coverage.filter(
    (d) => !["verified", "weekend"].includes(d.status),
  ).length;
  const hasResult = status === "COMPLETE" || status === "PARTIAL";
  const directory = join(
    root,
    "backtest-" + ist(started).replace(/[: ]/g, "-") + "-" + randomUUID(),
  );
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const save = async (name: string, contents: string) => {
    const path = join(directory, name);
    await writeFile(path, contents, {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600,
    });
    return path;
  };
  const summaryHeader = [
    "Strategy",
    "Setups",
    "Target hits",
    "SL hits",
    "Time exits",
    "Ambiguous",
    "Active",
    "Unavailable",
    "No entry",
    "Wins",
    "Losses",
    "Breakeven",
    "Win rate %",
    option ? "Net premium points" : "Net points",
    ...(option ? ["Net INR after configured costs"] : []),
  ];
  const summaryRows: Cell[][] =
    hasResult && report
      ? (premium?.stats ?? report.stats).map((s) => [
          s.strategy,
          s.setups,
          s.target,
          s.stop,
          s.expired,
          s.ambiguous,
          s.active,
          s.unavailable,
          s.noEntry,
          s.wins,
          s.losses,
          s.breakeven,
          s.winRate,
          s.netPoints,
          ...(option
            ? [
                premium?.stats.find((row) => row.strategy === s.strategy)
                  ?.netInr ?? null,
              ]
            : []),
        ])
      : [];
  const text =
    [
      "TRADEVISION AI — STRATEGY BACKTEST / RETEST REPORT (PAPER ONLY)",
      "Status: " + status,
      "Mode: " + (option ? "Option premium (long CE/PE)" : "Index points"),
      "Started: " + ist(started),
      "Finished: " + ist(finished),
      "Requested IST dates: " + request.from + " to " + request.to,
      "Strategies: " +
        tradeStrategies
          .filter(([key]) => request.layers.includes(key))
          .map(([, name]) => name)
          .join(", "),
      ...(request.confirmOrb && request.layers.includes("orb")
        ? ["ORB Confirm on · 5m retest or momentum within 3 candles · separate reversal and reclaim signals"]
        : []),
      "Plot outcomes requested: " +
        (!option && request.draw ? "Yes" : "No — report only"),
      ...(option
        ? [
            "Premium risk: " +
              risk.premiumStopPoints +
              " points; planned R:R 1:" +
              risk.rewardRisk,
            "Lots: " +
              risk.lots +
              "; round-trip fee INR: " +
              risk.roundTripFee +
              "; slippage per side: " +
              risk.slippagePerSide +
              " premium points",
            request.flashHistory
              ? "Source: " +
                flashSource +
                " + INDstocks historical option premiums."
              : "Source: reconciled Angel One index signals + INDstocks 1-minute contract OHLC (expired/live historical API).",
            ...(premium?.issue
              ? ["Premium history note: " + premium.issue]
              : []),
          ]
        : [
            "Stop points: " + (request.stopPoints ?? "strategy default"),
            ...(request.risk ? ["Planned R:R 1:" + risk.rewardRisk] : []),
            request.flashHistory
              ? "Source: " +
                flashSource +
                ". Only matched complete sessions count."
              : "Source: Angel One named chart export + broker history; only reconciled completed sessions count.",
          ]),
      ...(report
        ? [
            "Instrument: " + marketLabel(report.instrument),
            "Symbol: " + marketLabel(report.symbol),
            "Resolution: " +
              (["1", "5"].includes(report.resolution)
                ? report.resolution + "m"
                : "Unknown"),
            "Verified sessions: " + verified,
            "Excluded non-weekend dates: " + excluded,
            ...(premium
              ? [
                  "Verified index sessions: " +
                    report.coverage.filter((d) => d.status === "verified")
                      .length,
                  "Premium signals with missing history: " +
                    premium.trades.filter((t) => t.outcome === "unavailable")
                      .length,
                ]
              : []),
            "Verified native drawings: " + report.markers,
            ...(report.markerIssue
              ? ["Marking note: " + report.markerIssue]
              : []),
          ]
        : []),
      ...(hasResult
        ? [
            "",
            "STRATEGY SUMMARY (tab separated)",
            summaryHeader.join("\t"),
            ...summaryRows.map((row) =>
              row.map((value) => value ?? "").join("\t"),
            ),
          ]
        : [
            "",
            "NO PERFORMANCE RESULT: no verified completed sessions were available. Do not interpret this as zero trades or zero P&L.",
          ]),
      ...(report
        ? [
            "",
            "SESSION COVERAGE (IST)",
            ...coverage.map((d) => d.date + "\t" + d.status),
          ]
        : []),
      ...(report?.bigBarChecks
        ? [
            "",
            "BIG BAR TREND CHECKS (IST) · averages at setup close",
            "Only confirmed setups enter trade totals. Expired setups passed at the setup close but failed on the next candle.",
            "Candle start\tSetup close\tConfirmation close\tSide\tPrior trend\tRange / median\tBody %\tClose\tSMA 9\tEMA 9\tEMA 15\tStatus\tReason",
            ...report.bigBarChecks.map((b) =>
              [tradeTime(b.setup), tradeTime(b.setupClose), tradeTime(b.confirmed), b.side === 1 ? "Long" : "Short", b.priorTrend,
                b.rangeMultiple.toFixed(2), b.bodyPercent.toFixed(2), b.close.toFixed(2),
                b.sma9.toFixed(2), b.ema9.toFixed(2), b.ema15?.toFixed(2) ?? "Warming up",
                b.status, b.reason ?? ""].join("\t"),
            ),
          ]
        : []),
      "",
      "READ / RECONCILIATION TRACE",
      ...trace.map(traceLine),
      "",
      option
        ? "Resolved premium paper outcomes only; configured fees/slippage modeled, not actual fills. Independent setups, no portfolio/capital constraint or live orders. Gaps can exceed planned risk."
        : "Resolved paper outcomes only; no fees, slippage, actual fills, portfolio simulation or live orders.",
      "A partial range is not a full-range performance result. Weekend/no-data entries are not fabricated.",
      "This diagnostic stores no login details, API tokens, raw error messages, screenshots or page content.",
    ].join("\r\n") + "\r\n";
  const files: BacktestFiles = {
    directory,
    text: await save("report.txt", text),
    status,
  };
  if (!report || (option && !premium)) return files;
  try {
    files.coverage = await save(
      "coverage.csv",
      csv([
        [
          "Date (IST)",
          "Status",
          ...(premium
            ? [
                "Index verification",
                "Signals",
                "Premium unavailable",
                "Ambiguous",
              ]
            : []),
        ],
        ...(premium
          ? premium.coverage.map((d) => [
              d.date,
              d.status,
              report.coverage.find((day) => day.date === d.date)?.status,
              d.signals,
              d.unavailable,
              d.ambiguous,
            ])
          : coverage.map((d) => [d.date, d.status])),
      ]),
    );
    if (hasResult) {
      files.summary = await save(
        "strategy-summary.csv",
        csv([
          [
            "Report status",
            "From (IST)",
            "To (IST)",
            "Instrument",
            "Timeframe",
            "Verified sessions",
            "Excluded dates",
            ...summaryHeader,
            ...(option
              ? [
                  "Mode",
                  "Planned R:R",
                  "Premium stop points",
                  "Lots",
                  "Round-trip fee INR",
                  "Slippage per side points",
                ]
              : request.risk
                ? ["Planned R:R"]
                : []),
          ],
          ...summaryRows.map((row) => [
            status,
            request.from,
            request.to,
            marketLabel(report.instrument),
            report.resolution + "m",
            verified,
            excluded,
            ...row,
            ...(option
              ? [
                  "Option premium",
                  risk.rewardRisk,
                  risk.premiumStopPoints,
                  risk.lots,
                  risk.roundTripFee,
                  risk.slippagePerSide,
                ]
              : request.risk
                ? [risk.rewardRisk]
                : []),
          ]),
        ]),
      );
    }
    if (premium) {
      // Retain unavailable setups with blank prices/outcomes, never index P&L.
      files.trades = await save(
        "trades.csv",
        csv([
          [
            "Report status",
            "Mode",
            "Underlying",
            "Signal timeframe",
            "Strategy",
            "Confirmed IST",
            "Index close",
            "Option side",
            "Contract",
            "Expiry",
            "Strike",
            "Lot size",
            "Quantity",
            "Entry time IST",
            "Premium entry",
            "Premium SL",
            "Premium target",
            "Planned R:R",
            "Planned stop risk INR (before costs)",
            "Outcome",
            "Exit candle IST",
            "Premium exit",
            "Premium points after slippage",
            "Net INR after configured costs",
            "Reason",
          ],
          ...premium.trades.map((t) => [
            status,
            "Option premium",
            marketLabel(report.instrument),
            report.resolution + "m",
            t.strategy,
            tradeTime(t.confirmed),
            t.spotPrice,
            t.optionSide,
            t.contract?.symbol,
            t.contract?.expiry,
            t.contract?.strike,
            t.contract?.lotSize,
            t.quantity,
            tradeTime(t.entryTime),
            t.entry,
            t.stop,
            t.target,
            risk.rewardRisk,
            t.riskInr,
            outcomeText[t.outcome],
            tradeTime(t.barTime),
            t.exit,
            t.points,
            t.netInr,
            t.reason,
          ]),
        ]),
      );
    } else if (hasResult && !option) {
      files.trades = await save(
        "trades.csv",
        csv([
          [
            "Report status",
            "Instrument",
            "Timeframe",
            "Strategy",
            "Confirmed IST",
            "Side",
            "Entry",
            "Stop loss",
            "Target",
            "Outcome",
            "Exit candle IST",
            "Exit price",
            "Points",
            ...(request.risk ? ["Risk (index points)", "Planned R:R"] : []),
          ],
          ...report.trades.map((t) => [
            status,
            marketLabel(report.instrument),
            report.resolution + "m",
            t.strategy,
            tradeTime(t.confirmed),
            t.side === 1 ? "Long" : "Short",
            t.entry,
            t.stop,
            t.target,
            outcomeText[t.outcome],
            tradeTime(t.barTime),
            t.exit,
            t.points,
            ...(request.risk
              ? [Math.abs(t.entry - t.stop), risk.rewardRisk]
              : []),
          ]),
        ]),
      );
    }
  } catch {
    files.issue =
      "Some CSV files could not be saved. The text report is available.";
  }
  return files;
}
