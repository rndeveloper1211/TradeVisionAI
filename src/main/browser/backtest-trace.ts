import { probeSchema } from "../capture/chart-probe";
import type { RegionIssue } from "../capture/chart-region";

export type BacktestStage =
  | "chart-safety"
  | "request"
  | "identity"
  | "clear-markings"
  | "history-read"
  | "reconciliation"
  | "plot-markings"
  | "premium-history";
export type Batch = { from: string; to: string };
export type TraceCounts = {
  chartCandles?: number;
  brokerCandles?: number;
  referenceAvailable?: boolean;
  verifiedSessions?: number;
  incompleteSessions?: number;
  mismatchSessions?: number;
  noDataSessions?: number;
  trades?: number;
  markers?: number;
};
export type BacktestTraceEntry = {
  time: number;
  stage: BacktestStage;
  status: "started" | "passed" | "failed";
  batch?: Batch;
  counts?: TraceCounts;
  blocker?: RegionIssue;
  failureCode?: string;
};
export type BacktestTrace = (entry: BacktestTraceEntry) => void;

// CaptureGateError carries a validated structural issue. Never persist raw
// exception messages, URLs, stack traces, page text, or broker credentials.
function blockerOf(error: unknown): RegionIssue | undefined {
  if (!(error instanceof Error) || !("chartIssue" in error)) return;
  const parsed = probeSchema.safeParse({
    kind: "blocked",
    issue: error.chartIssue,
  });
  if (parsed.success && "issue" in parsed.data) return parsed.data.issue;
}

// Classify known errors without retaining raw exception text, which might
// include session URLs or broker responses.
export function backtestFailureCode(error: unknown): string {
  const blocker = blockerOf(error);
  if (blocker) return "chart-safety-" + blocker.reason;
  const message = error instanceof Error ? error.message : "";
  if (/native candle export API|named chart series unavailable/i.test(message))
    return "native-candle-api-unavailable";
  if (/native drawing API|drawing API/i.test(message))
    return "native-drawing-api-unavailable";
  if (/missing explicit time or OHLC fields/i.test(message))
    return "missing-ohlc-fields";
  if (/chart export timed out/i.test(message)) return "chart-export-timeout";
  if (/viewport history timed out/i.test(message))
    return "broker-history-timeout";
  if (
    /off-grid|invalid OHLC|invalid candle timestamp|conflicting duplicate/i.test(
      message,
    )
  )
    return "invalid-candle-data";
  if (
    /chart changed|snapshot expired|response expired|instrument or timeframe changed/i.test(
      message,
    )
  )
    return "chart-changed-or-expired";
  if (
    /select a regular|select 1m or 5m|unsupported intraday resolution/i.test(
      message,
    )
  )
    return "unsupported-timeframe";
  if (/chart to finish loading|wait for .*chart|restore the app/i.test(message))
    return "chart-not-ready";
  if (
    /too many .*candles|15,000 candles|viewport history supports/i.test(message)
  )
    return "candle-read-limit";
  if (/timeout|timed out/i.test(message)) return "operation-timeout";
  return "operation-failed";
}

export async function traceStep<T>(
  trace: BacktestTrace,
  stage: BacktestStage,
  run: () => T | Promise<T>,
  batch?: Batch,
  counts?: (result: T) => TraceCounts,
): Promise<T> {
  trace({ time: Date.now(), stage, status: "started", batch });
  try {
    const result = await run();
    trace({
      time: Date.now(),
      stage,
      status: "passed",
      batch,
      counts: counts?.(result),
    });
    return result;
  } catch (error) {
    trace({
      time: Date.now(),
      stage,
      status: "failed",
      batch,
      blocker: blockerOf(error),
      failureCode: backtestFailureCode(error),
    });
    throw error;
  }
}
