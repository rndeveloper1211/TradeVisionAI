import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  saveBacktestRun,
  csv,
  backtestFileStatus,
} from "../src/main/storage/backtest-reports";
import {
  traceStep,
  backtestFailureCode,
  type BacktestTraceEntry,
} from "../src/main/browser/backtest-trace";
import {
  dateOpen,
  summarizeTrades,
  type BacktestReport,
  type BacktestTrade,
} from "../src/shared/research/toolbar-backtest";
import type { ChartBacktestRequest } from "../src/shared/research/request";
import { commandSchema } from "../src/shared/schemas/ipc";

const start = dateOpen("2025-01-02");
const request: ChartBacktestRequest = {
  type: "chartBacktest",
  from: "2025-01-02",
  to: "2025-01-03",
  layers: ["orb"],
  draw: false,
};
const trade: BacktestTrade = {
  strategy: "15m ORB",
  side: 1,
  confirmed: start + 1200,
  entry: 100,
  stop: 90,
  target: 115,
  outcome: "target",
  barTime: start + 1200,
  exit: 115,
  points: 15,
};
const report: BacktestReport = {
  symbol: "NIFTY",
  instrument: "NIFTY 50",
  resolution: "5",
  from: request.from,
  to: request.to,
  coverage: [
    { date: request.from, status: "verified" },
    { date: request.to, status: "read-error" },
  ],
  trades: [trade],
  stats: summarizeTrades([trade], request.layers),
  markers: 0,
};
let scratch: string | undefined;
async function root() {
  scratch = await mkdtemp(join(tmpdir(), "tv-backtest-reports-"));
  return scratch;
}
afterEach(async () => {
  if (scratch) await rm(scratch, { recursive: true, force: true });
  scratch = undefined;
});
const attempt = {
  request,
  started: start * 1000,
  finished: (start + 5) * 1000,
  trace: [],
};
describe("backtest file reports", () => {
  it("writes actual partial summary, trades and coverage tables with unambiguous dates and status", async () => {
    const files = await saveBacktestRun(await root(), { ...attempt, report });
    expect(files.status).toBe("PARTIAL");
    expect(await readdir(files.directory)).toEqual([
      "coverage.csv",
      "report.txt",
      "strategy-summary.csv",
      "trades.csv",
    ]);
    const text = await readFile(files.text, "utf8");
    expect(text).toContain("Started: 2025-01-02 09:15:00 IST");
    expect(text).toContain("Verified sessions: 1");
    expect(text).toContain("Excluded non-weekend dates: 1");
    expect(await readFile(files.summary!, "utf8")).toContain(
      '"PARTIAL","2025-01-02","2025-01-03","NIFTY 50","5m",1,1,"15m ORB",1,1,0',
    );
    expect(await readFile(files.trades!, "utf8")).toContain(
      '"2025-01-02 09:35:00 IST","Long",100,90,115,"TARGET HIT"',
    );
    expect(await readFile(files.coverage!, "utf8")).toContain(
      '"2025-01-03","read-error"',
    );
  });
  it("writes only a failed diagnostic, including the sanitized blocker, never the raw error or fake results", async () => {
    const trace: BacktestTraceEntry[] = [];
    const blocker = Object.assign(new Error("Bearer private-credential-url"), {
      chartIssue: {
        reason: "order",
        boundary: { x: 389, y: 314, width: 27, height: 26 },
        overlay: {
          tag: "div",
          className: "order-launcher session-secret-fixture",
          boundary: { x: 389, y: 314, width: 27, height: 26 },
          frame: "top document",
          coordinateSpace: "viewport-relative DIP",
          reason: "unrecognized chart element",
        },
      },
    });
    await expect(
      traceStep(
        (e) => trace.push(e),
        "chart-safety",
        () => {
          throw blocker;
        },
      ),
    ).rejects.toBe(blocker);
    const files = await saveBacktestRun(await root(), { ...attempt, trace });
    expect(files.status).toBe("FAILED");
    expect(await readdir(files.directory)).toEqual(["report.txt"]);
    const text = await readFile(files.text, "utf8");
    expect(text).toContain("NO PERFORMANCE RESULT");
    expect(text).toContain("chart-safety | failed");
    expect(text).toContain(
      "blocker=order · x=389 y=314 width=27 height=26 DIP",
    );
    expect(text).toContain(
      "frame=top document · tag=div · classes=order-launcher",
    );
    expect(text).not.toContain("session-secret-fixture");
    expect(text).not.toContain("private-credential-url");
    expect(text).not.toContain("STRATEGY SUMMARY");
  });
  it("withholds performance CSVs when no complete session verifies and keeps unique run folders", async () => {
    const dir = await root();
    const noData = {
      ...report,
      coverage: [{ date: request.from, status: "mismatch" as const }],
      trades: [],
      stats: summarizeTrades([], request.layers),
    };
    const a = await saveBacktestRun(dir, { ...attempt, report: noData });
    const b = await saveBacktestRun(dir, { ...attempt, report: noData });
    expect(a.directory).not.toEqual(b.directory);
    expect(a.status).toBe("NO_VERIFIED_DATA");
    expect(await readdir(a.directory)).toEqual(["coverage.csv", "report.txt"]);
    expect(await readFile(a.text, "utf8")).toContain(
      "Do not interpret this as zero trades",
    );
    expect(
      backtestFileStatus({
        ...report,
        coverage: [{ date: request.from, status: "verified" }],
      }),
    ).toBe("COMPLETE");
  });
  it("escapes spreadsheet formulas and never accepts a renderer-supplied export destination", () => {
    expect(csv([["=1+1", "a,b", 'a"b', -5, null]])).toBe(
      '\uFEFF"\'=1+1","a,b","a""b",-5,\r\n',
    );
    expect(
      commandSchema.safeParse({ type: "openBacktestReports" }).success,
    ).toBe(true);
    expect(
      commandSchema.safeParse({
        type: "openBacktestReports",
        path: "C:\\arbitrary",
      }).success,
    ).toBe(false);
  });
});

it("records a fixed failure code rather than copying raw provider errors", () => {
  expect(
    backtestFailureCode(Error("Chart export timed out. private-secret")),
  ).toBe("chart-export-timeout");
  expect(
    backtestFailureCode(
      Error("Angel chart export: conflicting duplicate candle at 09:15"),
    ),
  ).toBe("invalid-candle-data");
  expect(backtestFailureCode(Error("https://private-token.invalid"))).toBe(
    "operation-failed",
  );
});
