import {
  readFileSync,
  appendFileSync,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { Broker, pastedToken } from "./indmoney-api";
import {
  checkFill,
  signals,
  indexTrade,
  metrics,
  risks,
  ratios,
  type Trade,
} from "./indmoney-analysis";
import {
  dateOpen,
  presetRange,
  sessionDate,
  tradeStrategies,
  type BacktestTrade,
} from "../src/shared/research/toolbar-backtest";
import { chooseHistoricalContract } from "../src/main/indices/historical-options";
import {
  premiumCutoff,
  premiumBase,
  replayPremiumTrade,
  type HistoricalContract,
} from "../src/shared/research/option-backtest";
import {
  marketRequest,
  MarketConnectionError,
  session,
} from "../src/main/browser/indstocks";
import type { Candle } from "../src/shared/chart-strategies";

const dir = join(
  homedir(),
  "TradeVisionAI-Reports",
  new Date().toISOString().replace(/[:.]/g, "-"),
);

const file = (name: string) => join(dir, name);
const headers = new Map<string, string[]>();
function csv(name: string, row: Record<string, unknown>) {
  const keys = headers.get(name) ?? Object.keys(row);
  if (!headers.has(name)) {
    headers.set(name, keys);
    writeFileSync(file(name), keys.join(",") + "\n");
  }
  const line = keys
    .map((k) => {
      const value = row[k];
      const s =
        typeof value === "number"
          ? String(+value.toFixed(6))
          : String(value ?? "").replace(/^[=+@-]/, "'$&");
      return '"' + s.replaceAll('"', '""') + '"';
    })
    .join(",");
  appendFileSync(file(name), line + "\n");
}
const now = Math.floor(Date.now() / 1000),
  today = sessionDate(now);
const fixed = { from: "2026-12-12", to: "2026-12-18" };
const notes = [
  "# INDmoney-only candle replay",
  "No verified Angel One candle export supplied. No hybrid comparison. Expired NIFTY lot metadata may come from NSE. See lotSource in trade-details.csv.",
  "Independent setups may overlap. No portfolio return. Blank metrics are undefined. Drawdown and losing streaks require non-overlapping trades. Fewer than 30 resolved trades are flagged as small samples.",
  "Times are Unix seconds. Baseline is one historical lot, 10 premium points, 1:2, zero costs. Sensitivity uses illustrative INR 40 round trip and/or 0.50 points per side. Index stops follow toolbar defaults. 15m and 30m settlement unsupported.",
];
const summary = "strategy-summary.csv",
  comparison = "risk-reward-comparison.csv",
  frames = "timeframe-comparison.csv",
  daily = "daily-performance.csv",
  details = "trade-details.csv",
  coverage = "session-coverage.csv";
const day = 86400;
const sessions = new Map<number, Map<number, Candle[]>>();
type Source = {
  contract?: HistoricalContract;
  bars: Candle[];
  reason?: string;
};
async function resolve(
  b: Broker,
  s: BacktestTrade,
  open: number,
  datesOk: boolean,
): Promise<Source> {
  const date = sessionDate(open);
  const missing = (reason: string) => ({ bars: [], reason });
  if (s.confirmed >= premiumCutoff(s)) return missing("After strategy cutoff");
  if (!datesOk) return missing("Expiry discovery failed");
  const past = b.old.find((d) => d >= date);
  const expiry = past ?? b.live.find((d) => d >= date);
  if (!expiry || dateOpen(expiry) - open > 45 * day)
    return missing("No verified nearby expiry");
  const contract = chooseHistoricalContract(await b.chain(expiry, !!past), s);
  if (!contract) return missing("No verified ATM contract");
  const key = past ? contract.symbol : "NFO_" + contract.securityId;
  const bars = await b.read("Replay " + contract.symbol, key, open, !!past);
  return { contract, bars, reason: b.failureFor(bars) };
}
function evidence(c?: Candle) {
  return c ? [c.time, c.open, c.high, c.low, c.close].join(" ") : "";
}
async function run(
  b: Broker,
  range: string,
  from: string,
  to: string,
  minutes: 1 | 5,
  datesOk: boolean,
) {
  const id = b.ids.get("NIFTY 50")!;
  const days = sessions.get(minutes) ?? new Map<number, Candle[]>();
  sessions.set(minutes, days);
  const meta = { range, from, to, minutes };
  const inputs: { s: BacktestTrade; bars: Candle[]; source: Source }[] = [];
  let complete = 0,
    gaps = 0;
  for (let open = dateOpen(from) - 6 * day; open <= dateOpen(to); open += day) {
    const weekend = session(open).weekend;
    const bars = weekend
      ? []
      : await b.read("NIFTY 50 replay", id, open, false, minutes);
    const ok = bars.length === 375 / minutes;
    if (ok) days.set(open, bars);
    if (open < dateOpen(from)) continue;
    const setups = ok ? signals(days, open, minutes) : [];
    if (ok) complete++;
    else if (!weekend) gaps++;
    const status = weekend
      ? "weekend"
      : ok
        ? "verified"
        : bars.length
          ? "incomplete"
          : b.halted
            ? "stopped"
            : "no data or holiday";
    csv(coverage, {
      ...meta,
      date: sessionDate(open),
      status,
      valid: bars.length,
      missing: weekend ? 0 : 375 / minutes - bars.length,
      setups: setups.length,
      reason: b.failureFor(bars),
    });
    for (const s of setups) {
      const source = await resolve(b, s, open, datesOk);
      inputs.push({ s, bars, source });
    }
  }
  let passed = false;
  function record(
    trades: Trade[],
    mode: string,
    rr: number,
    stop = 0,
    fee = 0,
    slip = 0,
  ) {
    const base = { ...meta, mode, rr, premiumSL: stop || null, fee, slip };
    const baseline =
      rr === 2 && !fee && !slip && (stop === 10 || mode === "index");
    const all = metrics(trades, mode === "premium");
    if (baseline) {
      notes.push(
        [
          range,
          from,
          to,
          minutes + "m",
          mode,
          complete + " complete sessions",
          gaps + " weekday gaps",
          all.setups + " setups",
          all.resolved + " resolved",
          all.missing + " missing",
        ].join(" · "),
      );
      if (mode === "premium")
        passed =
          complete === 5 &&
          !gaps &&
          all.resolved > 0 &&
          !all.missing &&
          !b.halted;
    }
    for (const [, strategy] of tradeStrategies) {
      const rows = trades.filter((t) => t.strategy === strategy);
      const result = {
        ...base,
        strategy,
        ...metrics(rows, mode === "premium"),
      };
      csv(comparison, result);
      if (baseline) {
        csv(summary, result);
        csv(frames, { ...result, supported: true });
      }
      const groups = new Map<string, Trade[]>();
      for (const row of rows) {
        const d = sessionDate(row.confirmed - 1);
        if (!groups.has(d)) groups.set(d, []);
        groups.get(d)!.push(row);
      }
      for (const [date, group] of groups)
        csv(daily, {
          ...base,
          strategy,
          date,
          ...metrics(group, mode === "premium"),
        });
    }
    for (const t of trades) {
      const p = "optionSide" in t ? t : undefined,
        c = p?.contract;
      csv(details, {
        ...base,
        strategy: t.strategy,
        confirmed: t.confirmed,
        direction: t.side,
        spot: p?.spotPrice ?? ("signalSpot" in t ? t.signalSpot : null),
        symbol: c?.symbol,
        expiry: c?.expiry,
        strike: c?.strike,
        side: c?.side,
        lot: c?.lotSize,
        lotSource: c ? (c.lotSource ?? "INDstocks") : undefined,
        quantity: p?.quantity,
        entry: t.entry,
        stop: t.stop,
        target: t.target,
        outcome: t.outcome,
        exitTime: t.barTime,
        exit: t.exit,
        points: t.points,
        netINR: p?.netInr,
        reason: p?.reason,
        entryOHLC: evidence(p?.entryCandle),
        exitOHLC: evidence(p?.outcomeCandle),
      });
    }
  }
  for (const rr of ratios)
    record(
      inputs.map(({ s, bars }) => indexTrade(s, bars, minutes * 60, rr)),
      "index",
      rr,
    );
  for (const risk of risks) {
    const trades = inputs.map(({ s, source }) =>
      source.contract
        ? source.reason
          ? {
              ...premiumBase(s),
              contract: source.contract,
              reason: source.reason,
            }
          : replayPremiumTrade(s, source.contract, source.bars, risk)
        : {
            ...premiumBase(s),
            ...(s.confirmed >= premiumCutoff(s)
              ? { outcome: "no-entry" as const }
              : {}),
            reason: source.reason,
          },
    );
    if (
      risk.rewardRisk === 2 &&
      risk.premiumStopPoints === 10 &&
      !risk.roundTripFee &&
      !risk.slippagePerSide
    ) {
      const failed = trades.filter(
        (t, i) => !checkFill(t, inputs[i]!.source.bars),
      ).length;
      const checked = trades.filter((t) => t.exit !== undefined).length;
      notes.push(
        range +
          " " +
          minutes +
          "m baseline OHLC checks, " +
          checked +
          " resolved, " +
          failed +
          " failed.",
      );
      if (failed) throw Error("Fill mismatch");
    }
    record(
      trades,
      "premium",
      risk.rewardRisk,
      risk.premiumStopPoints,
      risk.roundTripFee,
      risk.slippagePerSide,
    );
  }
  return passed;
}
async function main() {
  if (process.argv.includes("--network-check")) {
    try {
      const response = await marketRequest(
        fetch,
        new URL("https://api.indstocks.com/user/profile"),
        "",
      );
      console.log(
        "Network probe HTTP " + response.status + " (no credentials)",
      );
      await response.body?.cancel();
    } catch (error) {
      console.log(
        "Network probe " +
          (error instanceof MarketConnectionError
            ? error.message
            : "failed before HTTP response"),
      );
      process.exitCode = 1;
    }
    return;
  }
  mkdirSync(dir, { recursive: true });
  const buf = readFileSync(0);
  const offline = !buf.length;
  const b = new Broker(offline ? "" : pastedToken(buf.toString("utf8")) || " ");
  buf.fill(0);
  let result = "NOT TESTED";
  let reported = 0;
  function checkpoint() {
    for (const row of b.rows.slice(reported)) {
      const sanitized = {
        ...row,
        http: row.http || null,
        ms: row.status === "NOT TESTED" ? null : row.ms,
      };
      csv("api-verification.csv", sanitized);
      appendFileSync(
        file("api-verification.txt"),
        JSON.stringify(sanitized) + "\n",
      );
    }
    reported = b.rows.length;
    writeFileSync(
      file("final-backtest-report.md"),
      [notes[0], "Run in progress", ...notes.slice(1)].join("\n\n") + "\n",
    );
  }
  try {
    await b.probe(dateOpen(fixed.to), today);
    checkpoint();
    if (!offline) {
      result = "FAIL";
      if (b.verified && b.ids.has("NIFTY 50") && !b.halted) {
        const ok = await run(
          b,
          "7d",
          fixed.from,
          fixed.to,
          5,
          await b.dates(fixed.from, fixed.to, today),
        );
        checkpoint();
        if (ok) {
          result = "PASS";
          for (const period of ["30d", "90d", "6m", "1y"] as const) {
            const { from, to } = presetRange(period, now);
            const dates = await b.dates(from, to, today);
            for (const m of [5, 1] as const)
              if (!b.halted) {
                await run(b, period, from, to, m, dates);
                checkpoint();
              }
            if (b.halted) break;
          }
          if (b.rows.some((r) => r.status !== "PASS")) result = "PARTIAL";
        } else
          notes.push("Long ranges withheld because the first replay failed.");
      }
    }
  } catch {
    result = "FAIL";
    notes.push("Run interrupted. Inspect the last completed check.");
  } finally {
    b.clear();
    const firstFailure = b.rows.find((r) => r.status === "FAIL");
    if (firstFailure)
      notes.push(
        [
          "First failed check",
          firstFailure.endpoint,
          firstFailure.http ? "HTTP " + firstFailure.http : "No HTTP response",
          firstFailure.reason,
        ].join(" · "),
      );
    checkpoint();
    for (const name of [summary, comparison, frames, daily, details, coverage])
      if (!headers.has(name))
        writeFileSync(
          file(name),
          "status,reason\nNOT TESTED,No verified input\n",
        );
    notes.splice(
      1,
      0,
      "Result — " + result,
      "Initial window 12–18 December 2026, NIFTY 50, 5m. HTTP status is blank when no response was received.",
    );
    writeFileSync(file("final-backtest-report.md"), notes.join("\n\n") + "\n");
    console.log(result, dir);
    if (result === "FAIL" || result === "PARTIAL") process.exitCode = 1;
  }
}
await main().catch(() => {
  console.error("Verification could not finish.");
  process.exitCode = 1;
});
