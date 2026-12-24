// From the repository root, run node scripts/fib-pulse-variants.mjs.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import {
  cost,
  date,
  defaultFibPulse,
  ledger,
  load2026,
  loadEarlierYears,
  runFibPulse,
  stats,
} from "./fib-pulse-replay.mjs";

const output = "docs/fib-pulse-variants";
const modes = {
  all: "All",
  noFibCe: "No FIB CE",
  openEmaPe: "OPEN + EMA PE only",
};
const cases = [];
for (const setups of Object.keys(modes))
  for (const maxStop of [undefined, 40, 50])
    for (const full of [false, true])
      for (const ema20On15m of [false, true]) {
        const name = [
          modes[setups],
          maxStop ? "SL ≤ " + maxStop : "",
          full ? "Full T1" : "",
          ema20On15m ? "15m EMA20" : "",
        ]
          .filter(Boolean)
          .join(" · ");
        cases.push({
          name,
          full,
          options: { setups, maxStop, ema20On15m },
          results: {},
        });
      }
assert.equal(cases.length, 36);
assert.equal(cost, 2);
const base = cases[0];

function evaluate(variant, bars, first) {
  // A T2 multiple of 1 books both halves at T1. This also reopens the
  // position slot and starts cooldown on that bar.
  const settings = variant.full
    ? { ...defaultFibPulse, t2Mult: 1 }
    : defaultFibPulse;
  const { options } = variant;
  const rows = runFibPulse(bars, 300, 0.05, settings, options).trades.filter(
    (t) => date(t.time) >= first,
  );
  for (const t of rows) {
    assert(
      t.exit && t.time < t.exit.time && date(t.exit.time) === date(t.time),
    );
    assert(
      Math.abs(t.entry - t.initialStop) <= (options.maxStop ?? Infinity) + 1e-8,
    );
    if (options.setups === "openEmaPe")
      assert(["OPEN PE", "EMA PE"].includes(t.setup));
    if (options.setups === "noFibCe") assert.notEqual(t.setup, "FIB CE");
    if (variant.full) {
      assert.equal(t.t1, t.t2);
      if (t.exit.reason === "T2") t.exit.reason = "T1";
      assert(!t.bookedAt || t.exit.time === t.bookedAt);
      assert(
        Math.abs(t.exit.points - (t.side * (t.exit.price - t.entry) - cost)) <
          1e-7,
      );
    }
  }
  return {
    rows,
    ...stats(rows),
    stress: stats(rows, 4 - cost),
    highCost: stats(rows, 6 - cost),
  };
}

const sample = load2026();
for (const v of cases) {
  const s = (v.results[2026] = evaluate(v, sample.bars, sample.dates[0]));
  const halves = [true, false].map((early) =>
    s.rows.filter((t) => date(t.time) < "2026-07-01" === early),
  );
  s.halves = halves.map((h) => stats(h, 4 - cost).net);
  v.eligible = s.n >= 60 && s.halves.every((net) => Number(net) > 0);
  v.score = Number(s.stress.net) / Number(s.stress.dd);
}
const original = readFileSync("docs/fib-pulse-nifty-5m-2026-trades.csv", "utf8")
  .trim()
  .split(/\r?\n/)
  .slice(1);
assert.equal(original.length, base.results[2026].n);
for (const [i, t] of base.results[2026].rows.entries()) {
  const col = original[i].split(",");
  assert.equal(t.setup, col[0]);
  assert.equal(
    t.confirmed,
    Date.parse(col[2].replace(" ", "T") + ":00+05:30") / 1000,
  );
  assert.equal(t.exit.points.toFixed(6), col[14]);
}
const ranked = cases
  .filter((v) => v.eligible)
  .sort((a, b) => b.score - a.score);
const pick = ranked[0];
console.log("Eligible count", ranked.length);
console.table(
  ranked.slice(0, 5).map((v) => ({
    rules: v.name,
    net: v.results[2026].net,
    dd: v.results[2026].dd,
    net4: v.results[2026].stress.net,
    score: v.score,
  })),
);
if (process.argv.includes("--screen")) process.exit(0);

// Earlier years are loaded only after the 2026 ranking is complete.
const { a, b, bars25 } = loadEarlierYears();
assert.deepEqual(b.bars.slice(-300), sample.bars.slice(0, 300));
for (const v of cases) {
  v.results[2024] = evaluate(v, a.bars, a.dates[4]);
  v.results[2025] = evaluate(v, bars25, b.dates[0]);
}

const years = [2024, 2025, 2026];
const modeOnly = (setups) =>
  cases.find(
    (v) =>
      v.options.setups === setups &&
      !v.full &&
      !v.options.maxStop &&
      !v.options.ema20On15m,
  );
const pe = modeOnly("openEmaPe");
const noFibCe = modeOnly("noFibCe");
const main = [
  base,
  pe,
  noFibCe,
  ...cases.filter(
    (v) =>
      v.options.setups === "all" &&
      [v.options.maxStop, v.full, v.options.ema20On15m].filter(Boolean)
        .length === 1,
  ),
];
assert.equal(main.length, 7);
assert.equal(pick, pe, "Review the selection if the data or defaults change");
console.log("Sessions", a.dates[4], a.excluded, b.excluded);
for (const v of main) {
  console.log(
    v.name,
    years.map((y) => {
      const s = v.results[y];
      return [y, s.n, s.rate, s.net, s.dd, s.stress.net].join(" ");
    }),
  );
}
console.log(
  "Passed 4-point cost every year",
  cases
    .filter((v) => years.every((y) => v.results[y].stress.net > 0))
    .map((v) => v.name),
);

const allRows = (v) => years.flatMap((y) => v.results[y].rows);
const f = (n) => n.toFixed(2);
const trimmed = (rows, n) => {
  const sorted = rows.map((t) => t.exit.points).sort((x, y) => y - x);
  return f(sorted.slice(n).reduce((sum, p) => sum + p, 0));
};
const names = (v) => (v === base ? "Original" : v.name);
const winners = cases.filter((v) =>
  years.every((y) => v.results[y].stress.net > 0),
);
const csv = [
  [
    "Rules",
    "Year",
    "Trades",
    "Wins",
    "Losses",
    "Flat",
    "Win %",
    "Net pts at 2",
    "Avg pts",
    "Profit factor",
    "Max DD",
    "Max losing streak",
    "Net pts at 4",
    "DD at 4",
    "Net pts at 6",
    "Net ex best 3 at 2",
    "2026 rank",
  ],
];
for (const v of cases) {
  for (const y of years) {
    const s = v.results[y];
    csv.push([
      names(v),
      y,
      s.n,
      s.win,
      s.loss,
      s.flat,
      s.rate,
      s.net,
      s.mean,
      s.pf,
      s.dd,
      s.longest,
      s.stress.net,
      s.stress.dd,
      s.highCost.net,
      trimmed(s.rows, 3),
      ranked.includes(v) ? ranked.indexOf(v) + 1 : "",
    ]);
  }
}
writeFileSync(
  output + "-results.csv",
  csv.map((row) => row.join(",")).join("\n") + "\n",
);
ledger(allRows(pe), output + "-pe.csv");
ledger(allRows(noFibCe), output + "-no-fib-ce.csv");
const monthly = [
  [
    "Month",
    "Rules",
    "Trades",
    "Wins",
    "Net pts at 2",
    "Max DD pts",
    "Net pts at 4",
  ],
];
for (const year of years) {
  for (let m = 1; m <= 12; m++) {
    const month = year + "-" + String(m).padStart(2, "0");
    for (const v of main) {
      const rows = v.results[year].rows.filter((t) =>
        date(t.time).startsWith(month),
      );
      const s = stats(rows);
      monthly.push([
        month,
        names(v),
        s.n,
        s.win,
        s.net,
        s.dd,
        stats(rows, 4 - cost).net,
      ]);
    }
  }
}
writeFileSync(
  output + "-monthly.csv",
  monthly.map((row) => row.join(",")).join("\n") + "\n",
);
const lines = [
  "# FibPulse Pro 9/21 on NIFTY 50 · 5-minute replay",
  "",
  "## What changed across years",
  "",
  "The 2026 screen ranked **" +
    names(pick) +
    "** first. At 2 points per trade, this version earned " +
    pick.results[2026].net +
    " points in 2026 through 21 December. Its 2025 result fell from " +
    pick.results[2025].net +
    " to " +
    pick.results[2025].stress.net +
    " points when cost rose from 2 to 4.",
  "",
  "Disabling FIB CE improved net points and lowered drawdown versus the original in each of the three samples at 2 points per trade. At 4 points per trade, **" +
    winners.length +
    " of " +
    cases.length +
    " combinations** stayed positive in every year. The desktop profile remains unchanged.",
  "",
  "[All 36 combinations by year](./fib-pulse-variants-results.csv) · [Monthly comparisons](./fib-pulse-variants-monthly.csv) · [PE-only trades](./fib-pulse-variants-pe.csv) · [Trades without FIB CE](./fib-pulse-variants-no-fib-ce.csv)",
  "",
  "These simulations measure spot-index moves. CE means an upward move and PE a downward move. Option premium, lot sizes and rupee returns are outside the simulation.",
];
function table(title, labels, rows) {
  const line = (values) => "| " + values.join(" | ") + " |";
  lines.push(
    "",
    "## " + title,
    "",
    line(labels),
    line(labels.map((_, i) => (i ? "--:" : ":--"))),
    ...rows.map(line),
  );
}
table(
  "One rule change at a time",
  [
    "Rules",
    "2024 net",
    "2025 net",
    "2026 net",
    "2026 trades",
    "2026 wins %",
    "2026 PF",
    "2026 max DD",
  ],
  main.map((v) => {
    const s = v.results[2026];
    return [
      names(v),
      ...years.map((y) => v.results[y].net),
      s.n,
      s.rate,
      s.pf,
      s.dd,
    ];
  }),
);
lines.push(
  "",
  "The default total cost is 2 points per completed trade. The 2026 replay includes 238 regular sessions. It reproduces the setup, confirmation time and net result for every row of the [original 290 trades](./fib-pulse-nifty-5m-2026-trades.csv). The PE-only replay re-evaluates the full signal sequence. Removing a trade can free a position or change the cooldown.",
);
table(
  "Cost and dependence on large wins",
  [
    "Rules",
    "Year",
    "Trades",
    "Net at 2",
    "Net at 4",
    "Net at 6",
    "DD at 2",
    "Net excluding best 3 at 2",
  ],
  [base, pe, noFibCe].flatMap((v) =>
    years.map((y) => {
      const s = v.results[y];
      return [
        names(v),
        y,
        s.n,
        s.net,
        s.stress.net,
        s.highCost.net,
        s.dd,
        trimmed(s.rows, 3),
      ];
    }),
  ),
);
lines.push(
  "",
  "The last column removes each year's three largest winning trades from its existing ledger without generating replacement entries. It measures how concentrated the profits were. Changing the assumed cost leaves the entry rules unchanged.",
);
table(
  "All scored dates in order at 2 points per trade",
  [
    "Rules",
    "Trades",
    "Win %",
    "Net pts",
    "Pts/trade",
    "PF",
    "Max DD",
    "Losing streak",
  ],
  main.map((v) => {
    const s = stats(allRows(v));
    return [names(v), s.n, s.rate, s.net, s.mean, s.pf, s.dd, s.longest];
  }),
);
lines.push(
  "",
  "Drawdown is the largest peak-to-trough drop in cumulative closed-trade points. The combined table carries those points across years. Annual rows reset the peak each January. Profit factor divides positive net points by absolute negative net points. Rounded values are shown after aggregation.",
);
table(
  "2026 selection at 4 points per trade",
  ["Rules", "Jan–Jun", "Jul–21 Dec", "Net", "Max DD", "Net / DD"],
  ranked.map((v) => {
    const s = v.results[2026];
    return [names(v), ...s.halves, s.stress.net, s.stress.dd, f(v.score)];
  }),
);
lines.push(
  "",
  "The screen required at least 60 trades in 2026 and positive net points in each half at 4 points per trade. " +
    ranked.length +
    " combinations qualified. The ranking uses 2026 net divided by maximum drawdown at that cost. The script ranks the cases before evaluating earlier years. The earlier years provide retrospective checks. These comparisons do not establish future performance.",
  "",
  "## Rules and data",
  "",
  "- The 36 cases cross three setup selections, three stop limits, two exit plans and two trend settings. The first table isolates each change. Each replay starts fresh and uses the app engine with the original daily limits and cooldown.",
  "- All includes every setup. No FIB CE removes the bullish morning breakout before setup selection. An independently qualifying EMA CE can still trigger. OPEN + EMA PE only allows bearish opening-drive and EMA entries.",
  "- A 40 or 50 point cap rejects entries whose original stop exceeds the limit at confirmation. It leaves accepted stops in place. The uncapped version still uses the original ATR limit.",
  "- The baseline books half at 1R and moves the remaining stop to entry for a 2R target. Full T1 closes both halves at 1R. A stop takes precedence over targets within the same candle.",
  "- The 15m EMA20 filter requires the confirming 5m close above the last completed 15m EMA20 for CE and below it for PE. A 15m close at confirmation is included. No unfinished 15m candle contributes.",
  "- The project archive provides 1-minute NIFTY 50 OHLC. The loader checks file hashes, minute order and completeness. Each regular session uses 375 minutes aggregated into 75 candles from 09:15 IST. The simulation uses 5m bars to decide fills. Ledger setup and exit times are bar opens. Entry timestamps are confirmation closes.",
  "- 2024 uses " +
    (a.dates.length - 4) +
    " scored sessions from " +
    a.dates[4] +
    " through " +
    a.dates.at(-1) +
    ". The first four regular sessions initialize indicators because the archive has no 2023 warm-up. The 2025 and 2026 samples use four prior December sessions for initialization and score " +
    b.dates.length +
    " and " +
    sample.dates.length +
    " sessions respectively. Weekend and special dates excluded from the earlier files were " +
    [...a.excluded, ...b.excluded].join(", ") +
    ". The 2026 sample excludes 1 February and 8 November and ends on 21 December.",
  "- Reproduce from the project root with `node scripts/fib-pulse-variants.mjs`. The command uses the pinned archive in `.tools/fib-v3-oos-source` and the original trade CSV. Pass `--screen` for the 2026 ranking only.",
  "",
);
writeFileSync(output + ".md", lines.join("\n"));
