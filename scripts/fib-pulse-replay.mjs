import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { buildSync } from "esbuild";
import { load, dateTime } from "./nifty-5m-strategy-screen.mjs";

// Bundle the exact desktop engine and its defaults without writing a second build.
const bundle = buildSync({
  stdin: {
    contents:
      'export {runFibPulse} from "./src/shared/research/fib-pulse.ts"; export {defaultFibPulse,reversalFibPulse} from "./src/shared/research/fib-v3-config.ts";',
    resolveDir: process.cwd(),
  },
  platform: "node",
  format: "esm",
  bundle: true,
  write: false,
});
const { runFibPulse, defaultFibPulse, reversalFibPulse } = await import(
  "data:text/javascript;base64," +
    Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);
const { cost } = defaultFibPulse;

const date = (t) => dateTime(t).slice(0, 10);
const stamp = (t) => (t ? dateTime(t).slice(0, 16).replace("T", " ") : "");
const fmt = (x) => x.toFixed(2);

function stats(rows, extraCost = 0) {
  let net = 0,
    peak = 0,
    dd = 0,
    win = 0,
    loss = 0,
    gains = 0,
    losses = 0,
    streak = 0,
    longest = 0;
  for (const { exit } of rows) {
    const points = exit.points - extraCost;
    net += points;
    peak = Math.max(peak, net);
    dd = Math.max(dd, peak - net);
    if (points > 0) {
      win++;
      gains += points;
    }
    if (points < 0) {
      loss++;
      losses -= points;
    }
    streak = points < 0 ? streak + 1 : 0;
    longest = Math.max(longest, streak);
  }
  const n = rows.length;
  return {
    n,
    win,
    loss,
    flat: n - win - loss,
    rate: n ? ((win * 100) / n).toFixed(1) + "%" : "—",
    net: fmt(net),
    mean: n ? fmt(net / n) : "—",
    pf: losses ? fmt(gains / losses) : "—",
    dd: fmt(dd),
    longest,
  };
}

const header = [
  "Setup",
  "Setup bar IST",
  "Entry close IST",
  "Entry",
  "Initial SL",
  "T1",
  "T2",
  "T1 bar IST",
  "Exit bar IST",
  "Exit reason",
  "Exit price",
  "Stop first conflict",
  "Gross pts",
  "Cost pts",
  "Net pts",
  "Cumulative net pts",
  "Drawdown pts",
];
function ledger(rows, file) {
  let equity = 0,
    peak = 0;
  const lines = rows.map((t) => {
    const e = t.exit;
    equity += e.points;
    peak = Math.max(peak, equity);
    return [
      t.setup,
      stamp(t.time - 300),
      stamp(t.confirmed),
      t.entry,
      t.initialStop,
      t.t1,
      t.t2,
      stamp(t.bookedAt),
      stamp(e.time),
      e.reason,
      e.price,
      e.conflict,
      e.points + cost,
      cost,
      e.points,
      equity,
      peak - equity,
    ]
      .map((v) => (typeof v === "number" ? v.toFixed(6) : v))
      .join(",");
  });
  writeFileSync(file, [header.join(","), ...lines, ""].join("\n"));
}

function load2026() {
  const h1 = load("H1"),
    h2 = load("H2");
  const dates = [...h1.dates, ...h2.dates];
  const bars = [...h1.bars, ...h2.bars.filter((b) => b.d >= h2.start)].map(
    (b) => ({
      time: b.t,
      open: b.o / 20,
      high: b.h / 20,
      low: b.l / 20,
      close: b.c / 20,
    }),
  );

  return { bars, dates, h1, h2 };
}

export {
  runFibPulse,
  defaultFibPulse,
  reversalFibPulse,
  load2026,
  stats,
  ledger,
  stamp,
  date,
  cost,
};

function priorYear(year, expected, hash) {
  const data = readFileSync(
    ".tools/fib-v3-oos-source/NIFTY50_1min_" + year + ".csv",
  );
  assert.equal(
    createHash("sha1")
      .update("blob " + data.length + "\0")
      .update(data)
      .digest("hex"),
    hash,
  );
  const [header, ...lines] = data.toString().trim().split(/\r?\n/);
  assert.equal(header, "Epoch,Timestamp,Open,High,Low,Close");
  const days = new Map();
  for (const row of lines) {
    const [time, label, ...prices] = row.split(",");
    const t = Number(time),
      d = date(t);
    assert.equal(dateTime(t), label);
    assert(d.startsWith(String(year)));
    if (!days.has(d)) days.set(d, []);
    const [open, high, low, close] = prices.map(Number);
    assert(
      low > 0 && low <= Math.min(open, close) && Math.max(open, close) <= high,
    );
    assert(prices.every((p) => Math.abs(p * 20 - Math.round(p * 20)) < 1e-6));
    days.get(d).push({ time: t, open, high, low, close });
  }
  const bars = [],
    dates = [],
    excluded = [];
  for (const d of [...days.keys()].sort()) {
    const minutes = days.get(d);
    if (new Date(d).getUTCDay() % 6 === 0 || minutes.length !== 375) {
      excluded.push(d);
      continue;
    }
    const start = Date.parse(d + "T09:15:00+05:30") / 1000;
    assert(
      minutes.every((b, i) => b.time === start + 60 * i),
      d,
    );
    dates.push(d);
    for (let i = 0; i < 375; i += 5) {
      const block = minutes.slice(i, i + 5);
      bars.push({
        time: block[0].time,
        open: block[0].open,
        close: block[4].close,
        high: Math.max(...block.map((b) => b.high)),
        low: Math.min(...block.map((b) => b.low)),
      });
    }
  }
  assert.equal(dates.length, expected);
  return { bars, dates, excluded };
}
export function loadEarlierYears() {
  const a = priorYear(2024, 245, "35e0c5727c29b50e54c91ca756126c1697adb557");
  const b = priorYear(2025, 247, "718e4dae9170d8e623f04b27086e84e85c2e5230");
  const bars25 = [...a.bars.slice(-300), ...b.bars];

  return { a, b, bars25 };
}
