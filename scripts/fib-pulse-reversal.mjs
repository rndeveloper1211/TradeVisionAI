// From the repository root, run node scripts/fib-pulse-reversal.mjs.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  defaultFibPulse,
  reversalFibPulse,
  runFibPulse,
  load2026,
  loadEarlierYears,
  stats,
  ledger,
  date,
  stamp,
} from "./fib-pulse-replay.mjs";

const { a, b, bars25 } = loadEarlierYears();
const c = load2026();
const samples = [
  [a.bars, a.dates[4]],
  [bars25, b.dates[0]],
  [c.bars, c.dates[0]],
];
const out = "docs/fib-pulse-reversal";
const lines = [
  "# FibPulse CE Reversal · NIFTY 50, 5m",
  "",
  "Select **FibPulse · CE Reversal (paper) · 5m** in the Fib menu. The original 9/21 profile keeps its settings. [Pine version](./FibPulse_CE_Reversal.pine) · [Paper profile trades](./fib-pulse-reversal-trades.csv)",
  "",
  "The default reversal profile removes FIB CE and leaves FIB PE, OPEN and EMA setups available. The comparison below isolates the effect of removing FIB CE before adding reversal entries. Each row uses a fresh replay, so changed positions and cooldowns can affect subsequent signals.",
  "",
  "| Rules | Period | Trades | Win rate | Net at 2 pts | Net at 4 pts | PF at 2 pts | Max DD at 2 pts | REV trades | REV net at 2 pts |",
  "|:--|:--|--:|--:|--:|--:|--:|--:|--:|--:|",
];
function summary(name, period, rows) {
  const s = stats(rows),
    rev = stats(rows.filter((t) => t.setup === "REV CE"));
  lines.push(
    "| " +
      [
        name,
        period,
        s.n,
        s.rate,
        s.net,
        stats(rows, 2).net,
        s.pf,
        s.dd,
        rev.n,
        rev.net,
      ].join(" | ") +
      " |",
  );
}
const sets = [
  ["Original", defaultFibPulse, {}],
  ["No FIB CE", defaultFibPulse, { setups: "noFibCe" }],
  ["Reversal", reversalFibPulse, {}],
  [
    "Reversal + early entry",
    { ...reversalFibPulse, allowEarlyReversal: true },
    {},
  ],
];
for (const [name, settings, options] of sets) {
  const all = [];
  const replay = (bars) => runFibPulse(bars, 300, 0.05, settings, options);
  for (const [bars, first] of samples) {
    const rows = replay(bars).trades.filter((t) => date(t.time) >= first);
    for (const [i, t] of rows.entries()) {
      const prev = rows[i - 1];
      assert(
        t.exit && t.exit.time > t.time && date(t.time) === date(t.exit.time),
      );
      if (prev) assert(prev.exit.time <= t.time);
      if (t.setup !== "REV CE") continue;
      assert(prev?.side === -1 && prev.exit.reason === "SL");
      const elapsed = t.time - prev.exit.time;
      assert(elapsed <= 3600 && (settings.allowEarlyReversal || elapsed > 900));
      assert(t.entry > prev.stop);
      const end = bars.findIndex((b) => b.time === t.time);
      const signal = replay(bars.slice(0, end + 1));
      assert.equal(signal.trades.at(-1).initialStop, t.initialStop);
      assert.equal(signal.events.length, 1);
      assert.equal(signal.events[0].time, t.confirmed);
      assert(!signal.trades.at(-1).exit);
    }
    all.push(...rows);
    summary(name, first.slice(0, 4), rows);
  }
  summary(name, "Combined", all);
  if (name === "Reversal") ledger(all, out + "-trades.csv");
}
lines.push(
  "",
  "Most of the difference from the original comes from removing FIB CE. Few trades meet the reversal criteria. The early-entry setting allows a qualifying reversal on the PE stop bar or the next three bars. It is off by default.",
  "",
  "## How the signal works",
  "",
  "1. The most recent trade must have stopped out on its initial PE stop in this session within 12 bars. A T1 breakeven exit does not qualify.",
  "2. A green recovery closes above EMA21 while EMA9 is still at or below EMA21. The watch status is informational.",
  "3. The next 5m close must break the recovery high and the previous PE stop, with EMA9 crossing above EMA21. The green body must cover at least 60% of the range and close in the top quarter. The configured body minimum, RSI ceiling of 68, EMA21 distance, daily limit and stop cap still apply.",
  "4. Entry uses the confirmation close. The stop goes one tick below the confirmation low with at least 0.6 ATR risk. The default exit books half at 1R and moves the stop to entry, with the balance targeting 2R.",
  "",
  "## Scope and limitations",
  "",
  "These are historical NIFTY spot points, with total costs per closed trade of 2 or 4 points. Drawdown uses cumulative closed-trade points. The archive, exclusions and warm-up match the [earlier comparison](./fib-pulse-variants.md). The sample covers 5 Jan 2024 through 21 Dec 2026. These years have already been examined during development. The 23 December example motivated the rule and is outside these totals. The study does not model option premiums or submit orders.",
  "",
  "Reproduce with `node scripts/fib-pulse-reversal.mjs` from the repository root using the local minute archive.",
);
writeFileSync(out + ".md", lines.join("\n") + "\n");

// Optional local market snapshots from the 23 December diagnosis.
const yf = ".tools/fib-pulse-23-yf.json",
  upstox = ".tools/fib-pulse-23-nifty5.json";
if (existsSync(yf) && existsSync(upstox)) {
  const src = JSON.parse(readFileSync(yf, "utf8")),
    q = src.indicators.quote[0];
  const start = Date.parse("2026-12-23T09:15:00+05:30") / 1000;
  const end = start + 43 * 300;
  const prices = ["open", "high", "low", "close"];
  const tape = src.timestamp.flatMap((time, i) =>
    time % 300 || time >= end || !q.close[i]
      ? []
      : [
          {
            time,
            ...Object.fromEntries(
              prices.map((k) => [k, Math.round(q[k][i] * 20) / 20]),
            ),
          },
        ],
  );
  const today = JSON.parse(readFileSync(upstox, "utf8"))
    .reverse()
    .map(([dt, open, high, low, close]) => ({
      time: Date.parse(dt) / 1000,
      open,
      high,
      low,
      close,
    }))
    .filter((b) => b.time < end);
  for (const bars of [
    tape,
    [...tape.filter((b) => b.time < start), ...today],
  ]) {
    const run = (rows) => runFibPulse(rows, 300, 0.05, reversalFibPulse);
    const trade = run(bars).trades.at(-1);
    assert.equal(trade.setup, "REV CE");
    assert.equal(stamp(trade.confirmed), "2026-12-23 12:25");
    assert.equal(trade.entry, 25411.75);
    assert.equal(trade.initialStop, 25366.75);
    assert.equal(trade.t1, 25456.75);
    assert.equal(stamp(trade.bookedAt), "2026-12-23 12:40");
    assert(!trade.exit);
    assert.match(
      run(bars.filter((b) => b.time < trade.time)).status,
      /REV CE watch/,
    );
    console.log(
      "23 Dec replay through 12:50 IST",
      trade.setup,
      stamp(trade.confirmed),
      trade.entry,
      trade.initialStop,
      trade.t1,
      trade.t2,
    );
  }
}
