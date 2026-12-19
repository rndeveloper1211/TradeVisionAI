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
  if (!report.coverage.some((d) => d.status === "verified"))
    return "NO_VERIFIED_DATA";
  return report.coverage.some(
    (d) => !["verified", "weekend"].includes(d.status),
  )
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
  const status = backtestFileStatus(report);
  const verified =
    report?.coverage.filter((d) => d.status === "verified").length ?? 0;
  const excluded =
    report?.coverage.filter((d) => !["verified", "weekend"].includes(d.status))
      .length ?? 0;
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
    "Net points",
  ];
  const summaryRows: Cell[][] =
    verified && report
      ? report.stats.map((s) => [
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
        ])
      : [];
  const text =
    [
      "TRADEVISION AI — STRATEGY BACKTEST / RETEST REPORT (PAPER ONLY)",
      "Status: " + status,
      "Started: " + ist(started),
      "Finished: " + ist(finished),
      "Requested IST dates: " + request.from + " to " + request.to,
      "Strategies: " +
        tradeStrategies
          .filter(([key]) => request.layers.includes(key))
          .map(([, name]) => name)
          .join(", "),
      "Plot outcomes requested: " + (request.draw ? "Yes" : "No — report only"),
      "Stop points: " + (request.stopPoints ?? "strategy default"),
      "Source: Angel One named chart export + broker history; only reconciled completed sessions count.",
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
            "Verified native drawings: " + report.markers,
            ...(report.markerIssue
              ? ["Marking note: " + report.markerIssue]
              : []),
          ]
        : []),
      ...(verified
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
            ...report.coverage.map((d) => d.date + "\t" + d.status),
          ]
        : []),
      "",
      "READ / RECONCILIATION TRACE",
      ...trace.map(traceLine),
      "",
      "Resolved paper outcomes only; no fees, slippage, actual fills, portfolio simulation or live orders.",
      "A partial range is not a full-range performance result. Weekend/no-data entries are not fabricated.",
      "This diagnostic stores no login details, API tokens, raw error messages, screenshots or page content.",
    ].join("\r\n") + "\r\n";
  const files: BacktestFiles = {
    directory,
    text: await save("report.txt", text),
    status,
  };
  if (!report) return files;
  try {
    files.coverage = await save(
      "coverage.csv",
      csv([
        ["Date (IST)", "Status"],
        ...report.coverage.map((d) => [d.date, d.status]),
      ]),
    );
    if (verified) {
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
          ]),
        ]),
      );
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
