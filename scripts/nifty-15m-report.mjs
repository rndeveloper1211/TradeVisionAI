// Generate the two requested files from the frozen, independently audited stage results.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dateTime, plans, stats } from "./nifty-15m-strategy-screen.mjs";
const path = ".tools/nifty-15m/";
const digest = (file) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
const read = (name) => JSON.parse(readFileSync(path + name + ".json", "utf8"));
const [a, b, lock] = ["H1", "H2", "freeze"].map(read);
assert.equal(digest("scripts/nifty-15m-strategy-screen.mjs"), lock.engine);
assert.equal(digest(path + "H1.json"), lock.h1);
for (const h of [a, b]) {
  assert.equal(h.hash, lock.engine);
  assert.equal(h.revision, lock.revision);
  assert.deepEqual(h.plans, plans);
  assert.equal(h.prefixes, 2975);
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
const stem = "nifty-15m-strategy-screen-2026";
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
    "15m both",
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
const info = [
  "# NIFTY 50 · 15-minute strategy screen",
  "**NO-GO for all three strategies.** None met all four thresholds in both halves. The result holds after checking each trade against the one-minute archive.",
  "January 1 – December 21, 2026 IST · 238 regular sessions · 5,950 scored 15-minute bars · [CSV trade ledger](" +
    stem +
    "-trades.csv)",
  "## Results at a glance",
  "- **S1, opening-range breakout.** The 15-minute result went from −646.40 in H1 to +520.85 in H2. H2 cleared the return and trade-count gates, but its 312.25-point drawdown exceeded the 180-point limit. One-minute ordering reduced H2 drawdown to 308.05, still above the limit.\n- **S2, sweep reversal.** Both halves lost points. The primary replay recorded 32 targets in 83 trades. The minute audit recovered one more target.\n- **S3, EMA pullback.** It led the primary full-period ranking with +41.40. It took only 11 trades in H1 and 16 in H2. Its 11 target hits and three profitable time exits produced 14 wins.\n- **Ranking depends on fill order.** Resolving intrabar order moved S1 from −125.55 to +47.95, slightly ahead of S3. S1 still lost 555.10 points in H1 under the minute audit.",
  "## Pass criteria",
  "Each half independently required PF ≥ 1.25, net expectancy > 2.00 points per trade, maximum drawdown < 180 points and at least 25 trades. All gates use unrounded results. The primary ranking uses net points from the conservative 15-minute replay. S1 at 2R is a separate sensitivity.",
  verdicts,
  "## Master comparison · 1.5R",
  master(main),
  "H1 covers January 1 – June 30. H2 covers July 1 – December 21. Full combines the two scored sequences in time order, with a fresh four-session indicator warm-up in each half. No later December dates were scored. Each strategy runs separately, with one open position and at most one entry per session.",
  "Figures are simulated spot index points. Gross excludes the 2-point flat cost. Wins, losses, profit factor, average win, absolute average loss and expectancy use net trade P&L. PF divides total gains by absolute losses. Drawdown measures peak-to-trough closed-trade equity from zero and carries across the half boundary for Full. TP, SL and EOD count target, stop and 15:15 time exits. EOD can produce a win or a loss.",
  "## S1 sensitivity · 2R",
  master(panels.filter((p) => p.id === "S1-2R")),
  "The 2R replay shared all 210 entries and initial stops with S1. Its trades are labeled S1-2R in the ledger and are excluded from the primary ranking.",
  "## Monthly results · " + best + " leads the 15-minute replay",
  monthly(best, false),
  "Monthly drawdown resets to zero. Months without trades are included. December ends on the 21st.",
  "## One-minute execution audit",
  "An independent minute walk checked all " +
    total +
    " primary trades and " +
    sensitive +
    " sensitivity rows. It kept the original 15-minute entry and bracket prices, identified the first eligible minute for S2 and scanned forward only from entry. The first boundary touched determines the exit. When both occur within one minute, its opening price can establish priority. An unresolved tie uses the stop.",
  orderTable,
  "“15m both” counts bars touching both active exits without an opening price that settles the order. “S2 entry SL” counts trigger bars reaching the stop price, which can happen before entry. “Changed” counts a different exit category. All bracket levels, both sets of outcomes, individual times and ambiguity flags are in the ledger.",
  "- **January 29, 10:15 IST.** S1 PE entered at 25,211.65. That minute opened at 25,210.35 and ranged from 25,205.40 to 25,217.55. The 25,214.35 stop and both targets (25,207.60 and 25,206.25) were touched. Their exact order is unknowable from one-minute OHLC. This single entry affects two ledger rows. Both use SL, −4.70 each. Even a target-first fill would leave S1 negative in H1.\n- **July 10 and July 13.** S2 touched the stop price before the entry minute. July 10 stopped later. On July 13 the CE order triggered at 11:07 and reached target at 12:14. The audited result changed from −32.40 to +43.60.\n- **August 13, 10:52.** The minute opened 0.15 beyond the S1 stop within a 15-minute bar. The order-only audit holds the fill price fixed. Charging that extra 0.15 would put S1 at +47.80 for Full and S1-2R at −164.90. No other extra slippage was modeled.",
  "## Monthly results · " + auditedBest + " leads after the minute audit",
  monthly(auditedBest, true),
  "## Frozen definitions",
  "- **Shared.** Prices use integer 0.05 ticks. The OR midpoint and targets round to the nearest tick, with exact half-ticks rounded up in price. ATR(14) uses Wilder smoothing seeded with the first 14 true ranges. EMA starts at the first warm-up close, with smoothing 2/(length + 1). Both continue across sessions, including overnight gaps in true range. No volume is used. Risk must be positive and at most the smaller of 50 points and 1.5 times ATR at the completed signal close. Wider stops are skipped.\n- **S1_15m_ORB_Trend.** The 09:15–09:30 candle sets the range. Enter at the first eligible close above both ORH and EMA20 for CE, or below ORL and EMA20 for PE. A risk rejection leaves later closes eligible without a fresh cross. Stop at the nearer of the candle extreme or rounded OR midpoint.\n- **S2_15m_Sweep_Reversal.** A strict breach and close back through PDH or ORH requires an upper wick ≥ 40% of range. Reverse for PDL or ORL and the lower wick. Daily levels take label priority. Skip simultaneous opposing signals. The opening bar may sweep a prior-day level. Place a one-tick break order for the next 15-minute bar only. Gap entries fill at the worse of trigger and next open. Stop is one tick beyond the opposite sweep extreme. Check actual risk at fill with the sweep candle ATR.\n- **S3_15m_EMA_Pullback.** Impulse means the preceding same-day candle was green, closed above its own EMA9 and above the preceding candle’s high for CE. Mirror for PE. The pullback range must overlap the closed candle’s EMA9–EMA21 zone. For CE require EMA9 > EMA21, a close above the 09:15 open and a green candle. Reverse all for PE. Enter at close with a stop one tick beyond the pullback extreme.",
  "The entry window is 09:30–13:45 IST. S1 and S3 include the 13:45 close and start checking exits on the next bar. S2 uses a complete next bar ending no later than 13:45 and manages exits in the trigger bar. The primary model conservatively counts any stop touch there. Existing positions gap through stops at the 15-minute opening price and fill targets at the limit. Otherwise stops precede targets on ambiguous bars. Check exits through the bar ending 15:15 before closing any balance at that close.",
  "## Data and verification",
  "- **Source.** All input files matched the pinned Git blob IDs from [technovusin/nifty50-historical-data at " +
    lock.revision +
    "](https://github.com/technovusin/nifty50-historical-data/tree/" +
    lock.revision +
    "/1min). Each half has 119 sessions, 44,625 source minutes and 2,975 scored bars. Every regular session has 375 aligned minutes and 25 consecutive 15-minute buckets. IST labels, unique timestamps, OHLC bounds and the tick grid passed. No missing regular dates or bars.\n- **Warm-up.** H1 used " +
    a.warm.join(", ") +
    ". H2 used " +
    b.warm.join(", ") +
    ". These dates were excluded from scoring in the half they warmed. Prior-day highs and lows include the full preceding regular day through 15:30.\n- **Exclusions.** Weekends including February 1 (375 minutes) and November 8 (55 minutes) were excluded. Weekday closures were " +
    [...a.excluded, ...b.excluded].join(", ") +
    ". [NSE calendar](https://nsearchives.nseindia.in/content/circulars/CMTR71775.pdf) and [January 15 closure](https://nsearchives.nseindia.com/content/circulars/CMTR72260.pdf).\n- **Freeze.** H1 was scored before H2. The H2 command checked both the harness and H1 results against their recorded SHA-256 hashes. H2 is held out for this screen. Earlier research used overlapping dates on five-minute strategies. The split does not establish that all 2026 market history was previously unseen.\n- **Lookahead.** Both forward-only iterator replays matched. All 5,950 truncated histories matched the full pending orders, entries and exits visible at each close across the four variants. Zero mismatches. The signal is known at close and the model assumes a fill at that price for S1 and S3. A prefix test cannot establish actual live fill quality.",
  "Engine SHA-256 `" +
    lock.engine +
    "`  \nH1 results SHA-256 `" +
    lock.h1 +
    "`",
  "## Reproduction",
  "From the repository root with the pinned CSVs under `.tools/fib-v3-oos-source`, run these commands in order.",
  "```sh\nnode scripts/nifty-15m-strategy-screen.mjs h1\nnode scripts/nifty-15m-strategy-screen.mjs h2\nnode scripts/nifty-15m-report.mjs\n```",
  "",
];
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
    "Exit 15m",
    "Exit price 15m",
    "Gross pts",
    "Cost pts",
    "Net pts",
    "15m both",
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
