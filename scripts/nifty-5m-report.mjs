// Generate the two requested files from the frozen, independently audited stage results.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dateTime, plans, stats } from "./nifty-5m-strategy-screen.mjs";
const path = ".tools/nifty-5m/";
const digest = (file) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
const read = (name) => JSON.parse(readFileSync(path + name + ".json", "utf8"));
const [a, b, lock] = ["H1", "H2", "freeze"].map(read);
assert.equal(digest("scripts/nifty-5m-strategy-screen.mjs"), lock.engine);
assert.equal(digest(path + "H1.json"), lock.h1);
for (const h of [a, b]) {
  assert.equal(h.hash, lock.engine);
  assert.equal(h.revision, lock.revision);
  assert.deepEqual(h.plans, plans);
  assert.equal(h.prefixes, 8925);
  assert.equal(h.dates.length, 119);
  assert.equal(h.warm.length, 4);
  for (const { id, base, audit } of h.results) {
    const sub = h.trades.filter((t) => t.id === id);
    assert.deepEqual(stats(sub), base);
    assert.deepEqual(stats(sub, true), audit);
  }
}
assert(a.dates.at(-1) < b.dates[0]);
const dates = [...a.dates, ...b.dates],
  all = [...a.trades, ...b.trades];
const stem = "nifty-5m-strategy-screen-2026";
const fmt = (n, d = 2) =>
  n == null
    ? "—"
    : typeof n === "string"
      ? n
      : (
          (Math.sign(n) * Math.round((Math.abs(n) + 1e-10) * 10 ** d)) /
          10 ** d
        ).toFixed(d);
const signed = (n) => (n == null ? "—" : (n > 0 ? "+" : "") + fmt(n));
const pt = (n) => fmt(n / 20);
const pct = (n) => (n == null ? "—" : fmt(n, 1) + "%");
const exits = (s) => [s.TP, s.SL, s.EOD].join(" / ");
const wr = (s) => [s.n, s.w + " / " + s.l, pct(s.wr)];
const table = (cols, rows) =>
  [cols, cols.map((_, i) => (i === 0 ? "---" : "---:")), ...rows]
    .map((r) => "| " + r.join(" | ") + " |")
    .join("\n");
const ts = (t) => dateTime(t).slice(0, 16).replace("T", " ");
const yes = (x) => (x ? "Yes" : "No");
const metrics = [
  "Trades",
  "W / L",
  "Win rate",
  "Gross",
  "Cost",
  "Net",
  "PF",
  "Max DD",
  "Avg win",
  "Avg loss",
  "Exp.",
  "TP / SL / EOD",
];
const cells = (s) => [
  ...wr(s),
  signed(s.gross),
  fmt(s.cost),
  signed(s.net),
  fmt(s.pf, 3),
  fmt(s.dd),
  fmt(s.avgWin),
  fmt(s.avgLoss),
  signed(s.exp),
  exits(s),
];
const primary = plans.slice(0, 3).map((p) => p.id);
const windows = [
  ["H1", a.trades],
  ["H2", b.trades],
  ["Full", all],
];
const panels = plans.flatMap(({ id }) =>
  windows.map(([period, rows]) => {
    const group = rows.filter((t) => t.id === id);
    return { id, period, group, base: stats(group), audit: stats(group, true) };
  }),
);
const main = panels.filter((p) => primary.includes(p.id));
const rank = (key) =>
  main
    .filter((p) => p.period === "Full")
    .sort((p, q) => q[key].net - p[key].net)[0].id;
const best = rank("base"),
  auditedBest = rank("audit");
const master = (rows) =>
  table(
    ["Strategy", "Window", ...metrics],
    rows.map((p) => [p.id, p.period, ...cells(p.base)]),
  );
const failed = (s) =>
  ["PF", "expectancy", "DD", "trades"]
    .filter((_, i) => !s.gates[i])
    .join(", ") || "Pass";
const verdicts = table(
  ["Strategy", "H1 failed gates", "H2 failed gates", "Verdict"],
  primary.map((id) => {
    const [h1, h2] = main.filter((p) => p.id === id);
    return [
      id,
      failed(h1.base),
      failed(h2.base),
      [...h1.base.gates, ...h2.base.gates].every(Boolean) ? "GO" : "NO-GO",
    ];
  }),
);
const months = Array.from(
  { length: 12 },
  (_, i) => "2026-" + String(i + 1).padStart(2, "0"),
);
const monthly = (id, minute) =>
  table(
    [
      "Month",
      "Sessions",
      "Trades",
      "W / L",
      "Win rate",
      "Net",
      "PF",
      "Max DD",
      "Exp.",
      "TP / SL / EOD",
    ],
    months.map((m) => {
      const s = stats(
        all.filter((t) => t.id === id && t.d.startsWith(m)),
        minute,
      );
      return [
        m,
        dates.filter((d) => d.startsWith(m)).length,
        ...wr(s),
        signed(s.net),
        fmt(s.pf, 3),
        fmt(s.dd),
        signed(s.exp),
        exits(s),
      ];
    }),
  );
const orderTable = table(
  [
    "Strategy",
    "Window",
    "5m both",
    "S2 entry SL",
    "Changed",
    "Unresolved",
    "1m net",
    "1m PF",
    "1m DD",
    "1m exp.",
    "1m TP / SL / EOD",
  ],
  panels.map(({ id, period, group, audit: s }) => [
    id,
    period,
    group.filter((t) => t.conflict).length,
    group.filter((t) => t.entryBarStop).length,
    group.filter((t) => t.audit.why !== t.reason).length,
    group.filter((t) => t.audit.uncertain).length,
    signed(s.net),
    fmt(s.pf, 3),
    fmt(s.dd),
    signed(s.exp),
    exits(s),
  ]),
);
const total = all.filter((t) => t.id !== "S1-2R").length;
const sensitive = all.length - total;
const file = "docs/" + stem;

const rate = (s) => pct(s.n ? (100 * s.TP) / s.n : null);
const groupCells = (rows) => {
  const s = stats(rows);
  return [
    ...wr(s),
    rate(s),
    signed(s.gross),
    fmt(s.cost),
    signed(s.net),
    fmt(s.pf, 3),
    fmt(s.dd),
    signed(s.exp),
    signed(stats(rows, true).net),
  ];
};
const groups = (labels, split) =>
  table(
    [
      "Strategy",
      "Group",
      "Trades",
      "W / L",
      "Win rate",
      "TP rate",
      "Gross",
      "Cost",
      "Net",
      "PF",
      "Max DD",
      "Exp.",
      "1m net",
    ],
    primary.flatMap((id) =>
      labels.map((label) => [
        id,
        label,
        ...groupCells(all.filter((t) => t.id === id && split(t) === label)),
      ]),
    ),
  );
const bySide = groups(["CE", "PE"], (t) => (t.s === 1 ? "CE" : "PE"));
const byTime = groups(["Before noon", "Noon onward"], (t) =>
  ts(t.audit.fill).slice(11) < "12:00" ? "Before noon" : "Noon onward",
);
const byMonth = table(
  [
    "Month",
    "Sessions",
    ...primary.flatMap((id) => [id + " trades", id + " TP", id + " net"]),
  ],
  months.map((m) => [
    m,
    dates.filter((d) => d.startsWith(m)).length,
    ...primary.flatMap((id) => {
      const s = stats(all.filter((t) => t.id === id && t.d.startsWith(m)));
      return [s.n, s.TP, signed(s.net)];
    }),
  ]),
);
const byCost = table(
  [
    "Strategy",
    "Half",
    "Trades",
    "Gross/trade",
    "Net/trade",
    "TP rate",
    "1m TP rate",
    "SL in first bar",
    "All SL",
    "Positive months",
  ],
  main.map(({ id, period, group, base: s, audit: u }) => [
    id,
    period,
    s.n,
    signed(s.gross / s.n),
    signed(s.exp),
    rate(s),
    rate(u),
    group.filter((t) => t.reason === "SL" && t.bar === t.signal).length,
    s.SL,
    months.filter((m) => stats(group.filter((t) => t.d.startsWith(m))).net > 0)
      .length,
  ]),
);
const ambiguous = all.filter((t) => t.audit.uncertain);
const conflictTable = table(
  [
    "Variant",
    "Entry IST",
    "Side",
    "Entry",
    "SL",
    "Target",
    "Minute IST",
    "Fallback",
  ],
  ambiguous.map((t) => [
    t.id,
    ts(t.audit.fill),
    t.s === 1 ? "CE" : "PE",
    pt(t.entry),
    pt(t.stop),
    pt(t.target),
    ts(t.audit.k),
    t.audit.why,
  ]),
);
const oldDir = ".tools/nifty-15m/";
const earlier = ["H1", "H2"].map((h) =>
  JSON.parse(readFileSync(oldDir + h + ".json", "utf8")),
);
for (const [i, x] of earlier.entries()) {
  assert.equal(
    x.hash,
    "d902f04f1c3ed504499be013d5da562e15f789ebd28ab8745929416be49c4087",
  );
  assert.equal(x.revision, lock.revision);
  assert.deepEqual(x.dates, [a, b][i].dates);
  assert.deepEqual(x.warm, [a, b][i].warm);
}
const versus = table(
  [
    "Strategy",
    "Window",
    "5m trades",
    "15m trades",
    "5m TP rate",
    "15m TP rate",
    "5m net",
    "15m net",
    "5m minus 15m",
    "5m audit",
    "15m audit",
  ],
  main.map(({ id, period, base: s, audit: u }) => {
    const rows = earlier
      .filter((x) => period === "Full" || period === x.half)
      .flatMap((x) => x.trades.filter((t) => t.id === id));
    const v = stats(rows);
    return [
      id,
      period,
      s.n,
      v.n,
      rate(s),
      rate(v),
      signed(s.net),
      signed(v.net),
      signed(s.net - v.net),
      signed(u.net),
      signed(stats(rows, true).net),
    ];
  }),
);
const uncertainty = ambiguous.length
  ? conflictTable
  : "No unresolved same-minute orderings remained.";
const auditExtra = table(
  [
    "Variant",
    "Held minutes",
    "Pre-entry stop",
    "Entry gap pts",
    "SL gap pts",
    "1m net",
    "1m less extra gaps",
  ],
  panels
    .filter((p) => p.period === "Full")
    .map(({ id, group, audit: s }) => {
      const sum = (k) => group.reduce((z, t) => z + t.audit[k], 0);
      return [
        id,
        sum("seen"),
        group.filter((t) => t.audit.preStop).length,
        pt(sum("entryJump")),
        pt(sum("jump")),
        signed(s.net),
        signed(s.net - (sum("entryJump") + sum("jump")) / 20),
      ];
    }),
);
const passes = (id, k) =>
  main
    .filter((p) => p.id === id && p.period !== "Full")
    .every((p) => p[k].gates.every(Boolean));
const status = (k) =>
  primary.filter((id) => passes(id, k)).join(", ") || "None";
const top = main.find((x) => x.period === "Full" && x.id === best);
const s2Rows = all.filter((t) => t.id === "S2");
const levels = table(
  [
    "Half",
    "Sweep level",
    "Trades",
    "W / L",
    "Win rate",
    "Net",
    "PF",
    "Max DD",
    "1m net",
  ],
  windows.slice(0, 2).flatMap(([half, rows]) =>
    ["PDH", "PDL", "ORH", "ORL"].map((level) => {
      const trades = rows.filter((t) => t.id === "S2" && t.key === level);
      const s = stats(trades);
      return [
        half,
        level,
        ...wr(s),
        signed(s.net),
        fmt(s.pf, 3),
        fmt(s.dd),
        signed(stats(trades, true).net),
      ];
    }),
  ),
);
const preTrigger = table(
  [
    "Entry minute IST",
    "Level",
    "5m exit",
    "1m exit",
    "1m exit minute IST",
    "5m net",
    "1m net",
    "Change",
  ],
  s2Rows
    .filter((t) => t.audit.preStop)
    .map((t) => [
      ts(t.audit.fill),
      t.key,
      t.reason,
      t.audit.why,
      ts(t.audit.k),
      pt(t.net),
      pt(t.audit.net),
      signed((t.audit.net - t.net) / 20),
    ]),
);
const info = [
  "# NIFTY 50 · Five-minute strategy screen",
  "January 1 – December 21, 2026 IST · 238 regular sessions · 17,850 five-minute bars · [Trade ledger](" +
    stem +
    "-trades.csv) · [Previous 15-minute report](nifty-15m-strategy-screen-2026.md)",
  "**" +
    (status("base") === "None"
      ? "NO-GO for all three strategies."
      : "Passing strategies are " + status("base") + ".") +
    "** " +
    best +
    " ranked first by net points with " +
    signed(top.base.net) +
    " after costs and " +
    top.base.TP +
    " targets from " +
    top.base.n +
    " trades. Its average was " +
    signed(top.base.exp) +
    " points per trade. The one-minute order audit ranked " +
    auditedBest +
    " first.",
  "## Why the sweep result changed",
  "S2 took 78 trades in each half. Target hits fell from 39 to 30. Average net wins fell from 34.72 to 28.58 points. In H2 it lost 102.55 points before costs and 258.55 after costs. March alone contributed +331.65 points, more than the entire H1 gain.",
  "Across both halves, S2 earned 305.35 gross points against 312.00 in costs. Minute sequencing changed three stops into targets and added 133.40 points. The audited result was +126.75 overall, split between +366.40 in H1 and −239.65 in H2. Its audited drawdown was 513.45 points.",
  "## Results by half and full period",
  "H1 covers January 1 – June 30. H2 covers July 1 – December 21. Full combines the scored trades in chronological order. The 15-minute opening range stays fixed. Signals, EMA and ATR all use five-minute candles.",
  master(main),
  "Amounts are simulated NIFTY spot index points. Gross is before the flat 2-point cost per completed trade. Wins, losses, PF, average win, absolute average loss and expectancy use net outcomes. Drawdown follows cumulative closed trades from zero and carries across halves for Full. TP, SL and EOD are target, stop and square-off counts. Win rate and target rate can differ when a time exit wins or a small target fails to cover costs.",
  "## Pass criteria",
  "Both halves independently need PF ≥ 1.25, net expectancy > 2 points per trade, max drawdown < 180 points and at least 25 trades. Thresholds use unrounded results. Each strategy runs alone. The 2R sensitivity stays outside the ranking.",
  verdicts,
  "Strategies passing both halves after the one-minute order audit — **" +
    status("audit") +
    "**.",
  "## Target consistency and cost",
  byCost,
  "TP rate uses all trades. First-bar stops include the trigger candle for S2 and the next candle after the entry close for S1 and S3. Positive months use the conservative five-minute fills.",
  "## Matched five-minute and 15-minute results",
  versus,
  "Each comparison uses identical regular dates, opening range, 2-point cost and daily entry limit. Changing bar length also changes the elapsed time spanned by the indicators, sweep trigger and pullback. The 15-minute values come from the previously frozen results.",
  "## Monthly results · " + best + " at 1.5R",
  monthly(best, false),
  "Drawdown resets per month. December ends on December 21.",
  "## S2 by swept level",
  levels,
  "ORL reversals moved from +125.75 points in H1 to −163.45 in H2. Of the four groups, only ORH was positive in both halves. These are descriptive groups from the same replay. No level filtering was applied.",
  "### Stop level touched before the order triggered",
  preTrigger,
  "All four cases touched the stop level before a confirmed entry minute. Three subsequently reached target. June 5 hit the stop again after entry.",
  "## All three strategies by month",
  byMonth,
  "## Direction and entry time",
  groupsText(),
  bySide,
  byTime,
  "## S1 sensitivity · 2R",
  master(panels.filter((p) => p.id === "S1-2R")),
  "S1 used identical entries and initial stops in both exit variants. Ledger rows marked S1-2R are separate sensitivity results.",
  "## Independent one-minute order audit",
  "All " +
    total +
    " primary trades and " +
    sensitive +
    " sensitivity rows were checked minute by minute. The audit holds five-minute entry and bracket prices fixed and determines the order from the first eligible minute. For S2, a stop touched before the trigger cannot exit the position. When OHLC cannot establish order inside a minute, the adverse result is retained.",
  orderTable,
  "The both column counts ambiguous bars hitting both exits. S2 entry SL counts trigger bars touching the stop level. Changed counts exit category changes. Unresolved indicates one-minute bars where tick order is unknown.",
  uncertainty,
  "The following diagnostic separately deducts any extra jumps past order prices at one-minute opens. It leaves the original stop and target levels in place. These differences are excluded from the order-only results. Held minutes count the minutes inspected from fill through exit in each replay.",
  auditExtra,
  "## Frozen rules",
  "- **S1 ORB Trend.** Combine the first three candles for the 09:15–09:30 high and low. From the 09:35 through 13:45 closes take the first eligible close above ORH and EMA20 for CE, or below ORL and EMA20 for PE. Use the nearer stop at the bar extreme or rounded OR midpoint. A skipped risk check permits a later qualifying close without requiring a fresh cross.\n- **S2 Sweep Reversal.** A strict wick breach and close back through PDH or ORH with upper wick ≥ 40% gives a PE setup. Mirror for PDL or ORL and CE. Previous-day levels have label priority. Discard opposing simultaneous signals. Sweep closes run from 09:30 to 13:40. Enter one tick beyond the sweep extreme in the next five minutes only. A gap fills at the worse of the trigger and next open. The stop sits one tick beyond the opposite extreme. Check the actual initial risk against the sweep candle ATR.\n- **S3 EMA Pullback.** Require EMA9 above EMA21 and close above the 09:15 open for CE. The preceding same-day candle must be green, above its EMA9 and close beyond the prior high. The green pullback candle must intersect the EMA9–EMA21 zone. Mirror for PE. Use closes from 09:35 to 13:45 with the stop one tick outside the pullback candle.\n- **Shared execution.** One position and one trade per strategy per day. Use a 1.5R target. Skip risk above the smaller of 50 points and 1.5 × Wilder ATR14. The 0.05 grid rounds the midpoint and targets upward on an exact half-tick. S1 and S3 assume execution at signal close and first check exits on the next bar. S2 checks the trigger bar. Existing positions gap through stops at the five-minute open. Targets fill at their limit. Ambiguous bars use stop first. Check exits through the 15:10 bar, then square off at 15:15.",
  "## Data and verification",
  "- The [pinned one-minute archive](https://github.com/technovusin/nifty50-historical-data/tree/" +
    lock.revision +
    "/1min) matched the Git blob IDs. Each half has 119 regular sessions, 44,625 scored source minutes and 8,925 closed bars. All five-minute buckets contain five consecutive minutes. Each regular date had 75 bars with unique aligned timestamps and valid 0.05 tick prices. No volume was supplied.\n- Warm-up used " +
    a.warm.join(", ") +
    " for H1 and " +
    b.warm.join(", ") +
    " for H2. Warm-ups are excluded from the half they initialize. Indicators continue across days. EMA uses the first warm-up close and ATR starts with 14 true ranges. Prior-day levels use the full regular session.\n- Weekends, including February 1 and November 8, and the following weekday closures were excluded — " +
    [...a.excluded, ...b.excluded].join(", ") +
    ".\n- H1 completed before H2. The H2 command checked hashes for the engine and H1 results. The dates were previously used in other strategy research. This is a frozen comparison on known historical data.\n- Both forward-only runs matched. All 17,850 truncated replays matched the pending orders, entries and exits visible at each five-minute close for all variants. Zero lookahead mismatches were detected. The checks cannot validate real-world execution prices.",
  "Engine SHA-256 `" + lock.engine + "`  \nH1 SHA-256 `" + lock.h1 + "`",
  "## Reproduction",
  "Run from the repository root with the pinned files in `.tools/fib-v3-oos-source` and the prior 15-minute stage results in `.tools/nifty-15m`.",
  "```sh\nnode scripts/nifty-5m-strategy-screen.mjs h1\nnode scripts/nifty-5m-strategy-screen.mjs h2\nnode scripts/nifty-5m-report.mjs\n```",
  "",
];
function groupsText() {
  return "Full-period groups use the actual entry minute in IST. The noon split is descriptive only. Each group starts its own drawdown at zero.";
}
const csv = [
  [
    "ID",
    "Period",
    "Variant",
    "Strategy",
    "Target R",
    "Date IST",
    "Direction",
    "Level",
    "Signal close IST",
    "Trigger",
    "Entry minute IST",
    "Entry",
    "ATR14 at signal",
    "Initial SL",
    "Risk pts",
    "Target",
    "Exit bar start IST",
    "Exit 5m",
    "Exit price 5m",
    "Gross pts",
    "Cost pts",
    "Net pts",
    "5m both",
    "S2 trigger bar stop",
    "Stop before entry minute",
    "Audit exit minute IST",
    "Exit 1m",
    "Exit price 1m",
    "Net pts 1m",
    "Change pts",
    "Unresolved 1m",
    "Extra SL gap pts",
    "Extra entry gap pts",
    "Held minutes",
  ],
];
for (const t of all) {
  const p = plans.find((v) => v.id === t.id),
    u = t.audit;
  csv.push([
    csv.length,
    t.d <= a.dates.at(-1) ? "H1" : "H2",
    t.id,
    p.name,
    p.r,
    t.d,
    t.s === 1 ? "CE" : "PE",
    t.key,
    ts(t.signal),
    t.trigger === undefined ? "" : pt(t.trigger),
    ts(u.fill),
    pt(t.entry),
    fmt(t.atr / 20, 6),
    pt(t.stop),
    pt(t.risk),
    pt(t.target),
    ts(t.bar),
    t.reason,
    pt(t.exit),
    pt(t.gross),
    "2.00",
    pt(t.net),
    yes(t.conflict),
    yes(t.entryBarStop),
    yes(u.preStop),
    ts(u.k),
    u.why,
    pt(u.px),
    pt(u.net),
    pt(u.net - t.net),
    yes(u.uncertain),
    pt(u.jump),
    pt(u.entryJump),
    u.seen,
  ]);
}
assert(csv.every((r) => r.length === csv[0].length));
writeFileSync(
  file + "-trades.csv",
  csv
    .map((r) => r.map((v) => JSON.stringify(String(v))).join(","))
    .join("\r\n") + "\r\n",
);
writeFileSync(file + ".md", info.join("\n\n"));
console.log(total, sensitive, best, auditedBest);
