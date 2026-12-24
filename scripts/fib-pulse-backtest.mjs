// Run from the project root with node scripts/fib-pulse-backtest.mjs.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  runFibPulse,
  defaultFibPulse,
  load2026,
  stats,
  ledger,
  date,
  cost,
} from "./fib-pulse-replay.mjs";
const { bars, dates, h1, h2 } = load2026();
const out = "docs/fib-pulse-nifty-5m-2026";
const replay = (candles) => runFibPulse(candles, 300, 0.05, defaultFibPulse);
const run = replay(bars);
const trades = run.trades.filter((t) => date(t.time) >= h1.start);
assert.equal(bars.length, (dates.length + h1.warm.length) * 75);
assert.equal(new Set(bars.map((b) => b.time)).size, bars.length);
assert.deepEqual(
  replay(bars.slice(0, h1.bars.length)).trades,
  run.trades.filter((t) => date(t.time) < h2.start),
);
const byTime = new Map(bars.map((b) => [b.time, b]));
const daily = new Map();
for (const t of trades) {
  const d = date(t.time);
  daily.set(d, (daily.get(d) ?? 0) + 1);
  assert(daily.get(d) <= defaultFibPulse.maxTr);
  assert(t.exit && date(t.exit.time) === d && t.exit.time > t.time);
  assert.equal(t.confirmed, t.time + 300);
  assert.equal(byTime.get(t.time).close, t.entry);
  assert(t.side * (t.entry - byTime.get(t.time - 300).close) > 0);
  const gross =
    t.side *
    ((t.bookedAt ? (t.t1 + t.exit.price) / 2 : t.exit.price) - t.entry);
  assert(Math.abs(gross - cost - t.exit.points) < 1e-7);
}
const totals = stats(trades);
const warmTrades = run.trades.filter((t) => date(t.time) < h1.start);
assert(
  Math.abs(
    Number(totals.net) +
      warmTrades.reduce((s, t) => s + t.exit.points, 0) -
      run.metrics.net,
  ) < 0.006,
);
ledger(trades, out + "-trades.csv");
const lines = [
  "# FibPulse Pro 9/21 on NIFTY 50",
  "",
  "## 5-minute spot replay · 1 January to 21 December 2026",
  "",
  "Across " +
    dates.length +
    " regular sessions, " +
    daily.size +
    " had entries. The " +
    totals.n +
    " closed trades produced **" +
    totals.net +
    " net points** after " +
    cost +
    " points of cost per trade. The longest losing streak was " +
    totals.longest +
    " trades.",
  "",
  "CE and PE represent long and short moves in the index. The replay uses spot prices and excludes option premiums, strikes, lot sizes and rupee P&L. These are historical simulations.",
  "",
  "[Trade ledger](./fib-pulse-nifty-5m-2026-trades.csv) · [Source Pine script](./FibPulse_Pro_9_21.pine)",
];
function table(title, groups) {
  lines.push(
    "",
    "## " + title,
    "",
    "| Sample | Trades | Wins | Losses | Flat | Win rate | Net pts | Pts/trade | Profit factor | Max DD pts |",
    "|:--|--:|--:|--:|--:|--:|--:|--:|--:|--:|",
  );
  for (const [label, rows, extra] of groups) {
    const { n, win, loss, flat, rate, net, mean, pf, dd } = stats(rows, extra);
    lines.push(
      "| " +
        [label, n, win, loss, flat, rate, net, mean, pf, dd].join(" | ") +
        " |",
    );
  }
}
function split(key) {
  const groups = new Map();
  for (const t of trades) {
    const label = key(t);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(t);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b));
}
table("Results", [
  ["All sessions", trades],
  ...split((t) => (date(t.time) < h2.start ? "Jan–Jun" : "Jul–21 Dec")),
  ...split((t) => (t.side === 1 ? "CE" : "PE")),
]);
table(
  "Setups",
  split((t) => t.setup),
);
table(
  "Monthly results",
  split((t) => date(t.time).slice(0, 7)),
);
table(
  "Exit reasons",
  split((t) => t.exit.reason),
);
table(
  "Sensitivity to total cost per trade",
  [0, cost, 4, 6].map((n) => [n + " pts", trades, n - cost]),
);
lines.push(
  "",
  "Each row uses only the trades in that group. Maximum drawdown measures peak-to-trough declines in cumulative closed-trade points. Profit factor divides total positive net points by absolute negative net points. Net points above zero count as wins. Values are rounded after summing.",
);
const cached = ".tools/ind-bb-5.json";
if (existsSync(cached)) {
  const snapshot = JSON.parse(readFileSync(cached, "utf8"));
  const sample = snapshot.bars;
  assert.equal(snapshot.symbol, "INDI00012");
  assert.equal(snapshot.view.resolution, "5");
  assert(
    sample.every(
      (b, i) =>
        byTime.has(b.time) &&
        (!i || b.time > sample[i - 1].time) &&
        b.time + 300 <= snapshot.asOf,
    ),
  );
  const match = sample.map((b) => byTime.get(b.time));
  const diff = sample.filter((b, i) =>
    ["open", "high", "low", "close"].some((k) => b[k] !== match[i][k]),
  ).length;
  const broker = replay(sample).trades,
    archive = replay(match).trades;
  assert([...broker, ...archive].every((t) => t.exit));
  table("Saved INDmoney Flash cross-check", [
    ["INDmoney Flash", broker],
    ["Archive on matching timestamps", archive],
  ]);
  lines.push(
    "",
    date(sample[0].time) +
      " to " +
      date(sample.at(-1).time) +
      " IST. Both replays start with the same timestamps and no earlier candles. " +
      diff +
      " of " +
      sample.length +
      " candles differ in at least one OHLC value. This comparison overlaps the annual sample and is excluded from its totals.",
    "",
    "[Saved INDmoney trade ledger](./fib-pulse-nifty-5m-2026-indmoney.csv)",
  );
  ledger(broker, out + "-indmoney.csv");
  console.log(
    "Saved INDmoney",
    stats(broker),
    "Matched archive",
    stats(archive),
  );
}
lines.push(
  "",
  "## Replay details",
  "",
  "- The app engine used its default FibPulse settings on 5-minute candles built from the project's pinned NIFTY 50 minute archive. The loader checks source hashes and requires all 375 minutes per regular day. Four December 2025 sessions initialize indicators. The July replay continues from June without duplicate dates. Weekend special sessions are excluded.",
  "- The session starts at 09:15 IST. OPEN, FIB and EMA setups need the next 5-minute close to confirm. The morning range ends at 09:45. The daily limit is five entries.",
  "- Half exits at 1R. The remaining stop moves to entry with a 2R target. A stop precedes targets on the same bar. " +
    trades.filter((t) => t.exit.conflict).length +
    " candles had competing stop and target touches. The 15:10 bar closes at 15:15 IST.",
  "- Ledger entry times are confirmation closes. Setup, T1 and exit times identify candle opens. Exact intrabar fill times are unknown. The replay preserves the engine's unrounded risk levels.",
  "- Reproduce with `node scripts/fib-pulse-backtest.mjs` from the project root using the local archive in `.tools/fib-v3-oos-source`. The optional broker comparison uses `.tools/ind-bb-5.json`.",
  "",
);
writeFileSync(out + ".md", lines.join("\n"));
console.log("Archive", totals);
