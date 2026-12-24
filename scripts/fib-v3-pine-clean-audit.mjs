/** Run from repo root with node scripts/fib-v3-pine-clean-audit.mjs. Use --preset-parity to verify the production preset. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildSync } from "esbuild";
import { load, dateTime } from "./nifty-5m-strategy-screen.mjs";

const presetParity = process.argv.includes("--preset-parity");
const base = "fib-v3-pine-clean-5m-2026",
  out = base + "-sl-audit";
const read = (path) => readFileSync(path, "utf8");
const archive = ".tools/fib-v3-oos-source/";
const revision = "181fa5769d0139ec134d6c30619b8b03399e7a15";
const annual = (year) => archive + "NIFTY50_1min_" + year + ".csv";
const header1m = "Epoch,Timestamp,Open,High,Low,Close";
function missing(year) {
  return (
    "Missing " +
    annual(year) +
    ". Copy the pinned [annual file](https://github.com/technovusin/nifty50-historical-data/blob/" +
    revision +
    "/1min/" +
    year +
    "/NIFTY50_1min_" +
    year +
    ".csv) there. Use the original CSV with header `" +
    header1m +
    "`, Unix seconds and IST timestamps like `2025-01-01T09:15:00`. Run `node scripts/fib-v3-pine-clean-audit.mjs` again."
  );
}
// The existing 2026 H1 loader itself requires the last four 2025 sessions.
if (!existsSync(annual(2025))) {
  console.log(
    "## Validation & Stress-Test\n\n2025 OOS and 2026 H1 warm-up unavailable. " +
      missing(2025),
  );
  process.exit(presetParity ? 1 : 0);
}
const when = (t) => (t ? dateTime(t).slice(0, 16).replace("T", " ") : "");
const ticks = (x) => Math.round(x * 20);
const fmt = (n) =>
  ((Math.sign(n) * Math.round((Math.abs(n) + 1e-7) * 100)) / 100).toFixed(2);
const pct = (n, d) => (d ? ((100 * n) / d).toFixed(1) + "%" : "—");
const median = (xs) => {
  const a = [...xs].sort((a, b) => a - b);
  return (a[Math.floor(a.length / 2)] + a[Math.floor((a.length - 1) / 2)]) / 2;
};
const count = (rows, f) => rows.filter(f).length;
const ledger = read("docs/" + base + "-trades.csv")
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((l) => JSON.parse("[" + l + "]"));

const combined = { one: true, core: true, noMorningCE: true };
const variants = [
  { name: "Baseline · Split", split: true },
  { name: "Full T1 · Replay" },
  { name: "Full T1 + 1 Trade/Session", one: true },
  { name: "Full T1 + Prune Drags", prune: true },
  { name: "Full T1 + Core Edge Only", core: true },
  { name: "Full T1 + No Morning CE", noMorningCE: true },
  { name: "Full T1 + Time-Stop 6B", cap: 6 },
  { name: "Full T1 + Time-Stop 8B", cap: 8 },
  { name: "Combined A", ...combined },
  { name: "Combined B", ...combined, cap: 6 },
].map((v) => ({ ...v, trades: [], checks: 0, minutes: 0, gaps: 0 }));
const drags = new Set(["KEY", "FAIL", "RET", "EMA21", "HL"]);
const coreFamilies = new Set(["SWEEP", "LH", "PRE"]);
function accepts(v, c, prev, pm) {
  if (v.noMorningCE && !pm && c.side === 1) return false;
  const family = c.code.split(" ")[0];
  if (v.prune && drags.has(family)) return false;
  if (!v.core || coreFamilies.has(family)) return true;
  if (family !== "REJ") return false;
  const high = ticks(prev.high),
    low = ticks(prev.low);
  const wick =
    c.side === 1
      ? ticks(Math.min(prev.open, prev.close)) - low
      : high - ticks(Math.max(prev.open, prev.close));
  return high > low && wick * 5 >= (high - low) * 2;
}

// Run the preset's order logic on consecutive minutes of the current held bar.
// Only the outer closed-bar loop can move BE, count a loss or arm a new signal.
function minuteManager(minutes, cap) {
  return (manage, trade, bar, late, atCut, p) => {
    const deadline = cap && bar.time + 300 - trade.confirmed === cap * 300;
    let tookOne = false;
    for (let k = 0; k < 5; k++) {
      const m = minutes.get(bar.time + 60 * k);
      assert(m);
      const last = k === 4;
      let open = m.o / 20;
      // Original fill model only slips a gap on the first open of a 5m bar.
      if (k > 0 && trade.side * (open - trade.stop) < 0) open = trade.stop;
      const result = manage(
        tookOne ? { ...trade, bookedAt: bar.time } : trade,
        {
          time: bar.time,
          open,
          high: m.h / 20,
          low: m.l / 20,
          close: m.c / 20,
        },
        late,
        last && (atCut || deadline),
        p,
      );
      tookOne ||= result.tookOne;
      if (result.exit) {
        if (result.exit.reason === "Time" && deadline && !atCut)
          result.exit.reason = "Time-Stop " + cap + "B";
        return { tookOne, exit: result.exit };
      }
    }
    return { tookOne };
  };
}

// A new accumulator belongs to each replay, including every truncated prefix.
// The three 5m closes occur at :05/:10/:15 relative to the 09:15 IST open.
const ema20Filter = "15m EMA20",
  crossFilter = "15m EMA9/21";
function trend15() {
  let block, latest;
  const update = (prev, close, length) =>
    prev === undefined ? close : prev + (2 / (length + 1)) * (close - prev);
  return (bar) => {
    // 09:15 IST is aligned to a UTC 900-second boundary.
    const offset = bar.time % 900;
    if (offset === 0) {
      assert(!block);
      block = { ...bar, end: bar.time + 300 };
    } else {
      assert(block && bar.time === block.end);
      block.end += 300;
      block.high = Math.max(block.high, bar.high);
      block.low = Math.min(block.low, bar.low);
      block.close = bar.close;
    }
    if (offset === 600) {
      latest = {
        end: block.end,
        fast: update(latest?.fast, block.close, 9),
        mid: update(latest?.mid, block.close, 20),
        slow: update(latest?.slow, block.close, 21),
      };
      block = undefined;
    }
    return latest;
  };
}
function trendAllows(filter, side, close, confirmed, latest) {
  if (!latest) return false;
  assert.equal(latest.end, confirmed - (confirmed % 900));
  if (filter === ema20Filter) return side * (close - latest.mid) > 0;
  assert.equal(filter, crossFilter);
  return side * (latest.fast - latest.slow) > 0;
}

// Independently check every prefix against the 1m close of each fully elapsed
// quarter-hour. The reference calculation never feeds an order decision.
function checkTrend({ bars, minutes }) {
  const advance = trend15();
  const reference = new Map();
  let end,
    completed = 0;
  for (const b of bars) {
    const confirmed = b.t + 300;
    const state = advance({
      time: b.t,
      open: b.o / 20,
      high: b.h / 20,
      low: b.l / 20,
      close: b.c / 20,
    });
    if (b.i % 3 === 2) {
      end = confirmed;
      const close = minutes.get(end - 60).c / 20;
      for (const n of [9, 20, 21]) {
        const prev = reference.get(n);
        reference.set(
          n,
          prev === undefined ? close : (2 * close + (n - 1) * prev) / (n + 1),
        );
      }
      completed++;
    }
    assert.equal(state?.end, end);
    if (!state) continue;
    for (const [n, value] of [
      [9, state.fast],
      [20, state.mid],
      [21, state.slow],
    ])
      assert(Math.abs(reference.get(n) - value) < 1e-8, when(confirmed));
    if (b.i >= 2) {
      for (const side of [1, -1]) {
        assert.equal(
          trendAllows(ema20Filter, side, b.c / 20, confirmed, state),
          side * (b.c / 20 - reference.get(20)) > 0,
        );
        assert.equal(
          trendAllows(crossFilter, side, b.c / 20, confirmed, state),
          side * (reference.get(9) - reference.get(21)) > 0,
        );
      }
    }
  }
  assert.equal(completed * 3, bars.length);
  return bars.length;
}

// Hook only the research bundle. Reject source drift, never edit chart code.
async function engine() {
  const dir = resolve("src/shared/research");
  let source = read(resolve(dir, "fib-v3.ts")).replaceAll("\r\n", "\n");
  function replace(hook, body) {
    assert.equal(source.split(hook).length, 2, hook);
    source = source.replace(hook, body);
  }
  replace(
    "export function runFibV3(\n",
    "export function runFibV3(\n research: any,\n",
  );
  replace(
    ": manage(active, b, late, atCut, p);",
    ": research.manage(manage, active, b, late, atCut, p);",
  );
  replace(
    "let entries = 0,",
    "const entered = new Set<boolean>(); let entries = 0,",
  );
  replace("if (newDay) {", "if (newDay) { entered.clear();");
  replace(
    "entries < p.maxTrades &&",
    "(!research.one || !entered.has(pm)) && entries < p.maxTrades &&",
  );
  replace(
    "const eligible = ready",
    "const eligible = ready.filter(c => research.accepts(c,prev,pm,close,closeTime))",
  );
  const hook = "const { c, levels } = best;";
  replace(
    hook,
    hook +
      "\nentered.add(pm); if(!research.split){levels.t2 = levels.t1; levels.singleTarget = true;}",
  );
  const { outputFiles } = buildSync({
    stdin: {
      contents: source + '\nexport { pineFibV3 } from "./fib-v3-config";',
      loader: "ts",
      resolveDir: dir,
    },
    platform: "node",
    target: "es2017",
    format: "esm",
    bundle: true,
    write: false,
  });
  const { runFibV3, pineFibV3: p } = await import(
    "data:text/javascript;base64," +
      Buffer.from(outputFiles[0].contents).toString("base64")
  );
  assert.deepEqual(
    [p.cost, p.book, p.t1R, p.t2R, p.minReward],
    [2, 50, 1, 2, 1],
  );
  return (v, minutes) => {
    const policy = {
      one: v.one,
      split: v.split,
      accepts: (c, prev, pm) => accepts(v, c, prev, pm),
      manage: minuteManager(minutes, v.cap),
    };
    // Reprice entry eligibility, daily loss state and executions together.
    const config = { ...p, cost: v.cost ?? p.cost };
    return (bars) => {
      if (!v.filter) return runFibV3(policy, bars, 300, 0.05, config);
      const advance = trend15();
      let latest;
      const stream = {
        *entries() {
          for (const pair of bars.entries()) {
            latest = advance(pair[1]);
            yield pair;
          }
        },
      };
      const filtered = {
        ...policy,
        accepts: (c, prev, pm, close, confirmed) =>
          policy.accepts(c, prev, pm) &&
          trendAllows(v.filter, c.side, close, confirmed, latest),
      };
      return runFibV3(filtered, stream, 300, 0.05, config);
    };
  };
}

function snapshot(trades, t) {
  return trades
    .filter((x) => x.time <= t)
    .map((x) => ({
      ...x,
      stop: x.stopMovedAt <= t ? x.stop : x.initialStop,
      stopMovedAt: x.stopMovedAt <= t ? x.stopMovedAt : null,
      bookedAt: x.bookedAt <= t ? x.bookedAt : null,
      exit: x.exit?.time <= t ? x.exit : null,
    }));
}
function replay(
  run,
  { bars, dates, start },
  half,
  monthlyCuts = false,
  filter,
) {
  const input = bars.map((b) => ({
    time: b.t,
    open: b.o / 20,
    high: b.h / 20,
    low: b.l / 20,
    close: b.c / 20,
  }));
  const full = run(input);
  assert.deepEqual(
    run({
      *entries() {
        yield* input.entries();
      },
    }),
    full,
  );
  const trades = full.trades
    .filter((t) => when(t.time).slice(0, 10) >= start)
    .map((t) => ({ ...t, half }));
  const cuts = new Set();
  dates.forEach((d, i) => {
    if (!monthlyCuts || dates[i + 1]?.slice(0, 7) !== d.slice(0, 7))
      cuts.add((i + 5) * 75 - 1);
  });
  for (const month of new Set(dates.map((d) => d.slice(0, 7)))) {
    const last = trades.filter((t) => when(t.time).startsWith(month)).at(-1);
    if (last) cuts.add(input.findIndex((b) => b.time === last.time) - 1);
    if (filter) {
      // Test at the entry boundary and at both incomplete 15m phases.
      const i = last
        ? input.findIndex((b) => b.time === last.time)
        : bars.findIndex(
            (b) => b.d.startsWith(month) && b.d >= start && b.i === 12,
          );
      assert(i >= 0);
      const first = i - (i % 3);
      for (const j of [first, first + 1, first + 2]) cuts.add(j);
    }
  }
  for (const i of cuts) {
    const cut = input[i].time;
    assert.deepEqual(
      snapshot(run(input.slice(0, i + 1)).trades, cut),
      snapshot(full.trades, cut),
    );
  }
  return { trades, checks: cuts.size };
}

function verify(t, row) {
  const e = t.exit;
  assert.deepEqual(
    [
      t.half,
      t.setup,
      when(t.confirmed),
      t.level.toFixed(5),
      t.entry,
      t.initialStop,
      t.t1,
      t.t2,
      when(t.bookedAt),
      when(t.stopMovedAt + 300),
      when(e.time),
      e.reason,
      e.price,
      e.points,
      e.conflict ? "Yes" : "No",
    ].map(String),
    row,
  );
}
const names = {
  ORL: "0",
  "H-0.618": "0.382",
  "0.500": "0.500",
  "L+0.618": "0.618",
  ORH: "1",
  "L+1.618": "1.618",
  "H-1.618": "-0.618",
};
function label(t) {
  const code = t.setup.replace(/^(CE|PE) (PM )?/, ""),
    family = code.split(" ")[0];
  const ratio =
    code === "RET 1.0"
      ? t.side === 1
        ? "1"
        : "0"
      : code === "PB 0.618"
        ? t.side === 1
          ? "0.618"
          : "0.382"
        : (names[code.slice(family.length + 1)] ?? "Other");
  return {
    family,
    ratio,
    session: t.setup.includes(" PM ") ? "Afternoon" : "Morning",
  };
}
const trace = [
  [
    "Trade ID",
    "Setup",
    "Entry close IST",
    "Bar start IST",
    "Held bar",
    "Open",
    "High",
    "Low",
    "Close",
    "Active SL",
    "MFE min pts",
    "MFE max pts",
    "Events",
    "Stop minute IST",
  ],
];
function audit(t, byTime, minutes, id, v) {
  const s = t.side,
    e = ticks(t.entry),
    sl = ticks(t.initialStop),
    r = s * (e - sl),
    one = e + s * r,
    two = t.singleTarget ? one : e + 2 * s * r;
  assert.equal(t.confirmed, t.time + 300);
  assert.equal(byTime.get(t.time).c, e);
  assert(r > 0 && ticks(t.t1) === one && ticks(t.t2) === two);
  const setup = byTime.get(t.time - 300);
  const wick =
    s === 1
      ? Math.min(setup.o, setup.c) - setup.l
      : setup.h - Math.max(setup.o, setup.c);
  const wickPct = (100 * wick) / (setup.h - setup.l);
  let booked,
    moved,
    reason,
    price,
    exitMinute,
    gapDelta = 0,
    lower = 0,
    upper = 0,
    held = 0,
    barTime;
  // Walk prices in integer ticks. No post-exit extremes feed the pre-exit excursion.
  for (let time = t.confirmed; !reason; time += 300) {
    const b = byTime.get(time);
    assert(b && b.d === setup.d);
    held++;
    barTime = time;
    const stop = moved ? e : sl;
    const events = [];
    for (let k = time; k < time + 300; k += 60) {
      const m = minutes.get(k);
      v.minutes++;
      const fav = s === 1 ? m.h : m.l,
        adv = s === 1 ? m.l : m.h;
      const stopHit = s * (adv - stop) <= 0,
        gap = s * (m.o - stop) <= 0;
      const goal = booked ? two : one;
      const hit = s * (fav - goal) >= 0;
      assert(
        !(stopHit && hit && !gap && s * (m.o - goal) < 0),
        "Unresolved stop and target at " + when(k),
      );
      lower = Math.max(lower, s * (m.o - e));
      upper = Math.max(lower, gap ? 0 : s * (fav - e));
      if (!gap && !booked && !t.singleTarget && s * (fav - one) >= 0) {
        booked = k;
        events.push("T1 " + when(k));
      }
      if (!gap && s * (fav - two) >= 0 && (!stopHit || s * (m.o - two) >= 0)) {
        price = two;
        reason = t.singleTarget ? "Target" : "T2";
        lower = upper = s * (two - e);
      } else if (stopHit) {
        if (gap && k !== time && m.o !== stop) {
          v.gaps++;
          gapDelta = (s * (m.o - stop)) / (booked ? 40 : 20);
        }
        // Preserve the frozen five-minute fill convention on within-bar gap-throughs.
        price = gap && k === time ? m.o : stop;
        reason = price !== stop ? "Gap SL" : moved ? "BE" : "SL";
      } else {
        lower = upper;
        if ((b.i === 71 || held === v.cap) && k === time + 240) {
          price = m.c;
          reason = b.i === 71 ? "Time" : "Time-Stop " + v.cap + "B";
        }
      }
      if (reason) {
        exitMinute = k;
        events.push(reason);
        break;
      }
    }
    if (!reason && booked && !moved && s * (b.c - e) >= 1) {
      moved = time;
      events.push("BE next bar");
    }
    if (v === variants[0] && t.exit.reason === "SL")
      trace.push([
        id,
        t.setup,
        when(t.confirmed),
        when(time),
        held,
        b.o / 20,
        b.h / 20,
        b.l / 20,
        b.c / 20,
        stop / 20,
        lower / 20,
        upper / 20,
        events.join(" + "),
        when(exitMinute),
      ]);
  }
  const cost = v.cost ?? 2;
  const net =
    (s * ((booked ? (one + price) / 2 : price) - e) - ticks(cost)) / 20;
  assert.deepEqual(
    [
      reason,
      barTime,
      price,
      booked ? booked - (booked % 300) : undefined,
      moved,
    ],
    [
      t.exit.reason,
      t.exit.time,
      ticks(t.exit.price),
      t.bookedAt,
      t.stopMovedAt,
    ],
  );
  assert(Math.abs(net - t.exit.points) < 1e-7);
  let revisit = "";
  if (!v.validation && reason === "SL" && byTime.get(barTime).i <= 68) {
    revisit = [1, 2, 3].some((i) => {
      const b = byTime.get(barTime + 300 * i);
      return s * ((s === 1 ? b.h : b.l) - one) >= 0;
    })
      ? "Yes"
      : "No";
  }
  return {
    id,
    ...label(t),
    half: t.half,
    setup: t.setup,
    side: s === 1 ? "CE" : "PE",
    entry: when(t.confirmed),
    risk: r / 20,
    entryPrice: e / 20,
    stop: sl / 20,
    target: one / 20,
    level: t.level,
    wickPct,
    held,
    booked: when(booked),
    initialStopExit: (reason === "SL" || reason === "Gap SL") && !moved,
    reason,
    exitMinute: when(exitMinute),
    gapDelta,
    exitPrice: price / 20,
    lower: lower / 20,
    upper: upper / 20,
    loR: lower / r,
    hiR: upper / r,
    revisit,
    net,
    paired: booked ? r / 20 - cost : net,
  };
}
async function verifyPreset(prior, current) {
  const { outputFiles } = buildSync({
    stdin: {
      contents:
        'export { runFibV3 } from "./fib-v3"; export { combo2FibV3 } from "./fib-v3-config";',
      loader: "ts",
      resolveDir: resolve("src/shared/research"),
    },
    platform: "node",
    format: "esm",
    bundle: true,
    write: false,
  });
  const { runFibV3, combo2FibV3 } = await import(
    "data:text/javascript;base64," +
      Buffer.from(outputFiles[0].contents).toString("base64")
  );
  const candle = ({ t, o, h, l, c }) => ({
    time: t,
    open: o / 20,
    high: h / 20,
    low: l / 20,
    close: c / 20,
  });
  for (const [period, dataset, expected] of [
    [
      "2025 OOS",
      prior,
      [
        [62, "74.40"],
        [58, "65.35"],
      ],
    ],
    [
      "2026",
      current,
      [
        [69, "196.60"],
        [67, "112.20"],
      ],
    ],
  ]) {
    for (const cost of [2, 3]) {
      let trades = 0,
        net = 0,
        checks = 0;
      for (const [half, data] of Object.entries(dataset)) {
        const oracle = makeRunner(
          { one: true, core: true, split: true, filter: ema20Filter, cost },
          data.minutes,
        );
        const run = (bars) => {
          const result = runFibV3(
            bars,
            300,
            0.05,
            { ...combo2FibV3, cost },
            false,
            {
              get(time) {
                const minute = data.minutes.get(time);
                return minute && candle(minute);
              },
            },
          );
          assert.equal(result.comboMinuteFallbacks, 0);
          assert(
            result.trades.every((t) => when(t.time).slice(0, 10) >= data.start),
          );
          return result;
        };
        const actual = replay(run, data, half, false, ema20Filter);
        assert.deepEqual(
          actual.trades,
          replay(oracle, data, half, true, ema20Filter).trades,
        );
        checks += actual.checks;
        for (const trade of actual.trades) {
          assert(trade.exit);
          trades++;
          net += trade.exit.points;
        }
      }
      assert.deepEqual([trades, fmt(net)], expected[cost - 2]);
      console.log(
        period +
          " @ " +
          cost +
          " pts: " +
          trades +
          " trades, +" +
          fmt(net) +
          " net, " +
          checks +
          " app prefix checks, no 5m exit fallbacks",
      );
    }
  }
}

const makeRunner = await engine();
const rows = variants[0].trades,
  dynamic = variants[1].trades;
function evaluate(half, data, runs) {
  const byTime = new Map(data.bars.map((b) => [b.t, b]));
  for (const v of runs) {
    const list = v.trades;
    const seen = new Set();
    const result = replay(
      makeRunner(v, data.minutes),
      data,
      half,
      v.validation,
      v.filter,
    );
    v.checks += result.checks;
    for (const t of result.trades) {
      if (list === rows) verify(t, ledger[list.length]);
      assert.equal(!!t.singleTarget, !v.split);
      assert(!t.exit.conflict);
      const row = audit(t, byTime, data.minutes, list.length + 1, v);
      const session = row.entry.slice(0, 10) + row.session;
      if (v.one) assert(!seen.has(session));
      seen.add(session);
      if (v.noMorningCE) assert(row.session !== "Morning" || row.side === "PE");
      if (v.prune) assert(!drags.has(row.family));
      if (v.core)
        assert(
          coreFamilies.has(row.family) ||
            (row.family === "REJ" && row.wickPct >= 40),
        );
      if (v.cap) assert(row.held <= v.cap);
      list.push(row);
    }
    console.error(
      data.start,
      v.name,
      v.cost ?? 2,
      "pts",
      result.trades.length,
      "trades",
      result.checks,
      "prefixes",
    );
  }
}
const current = { H1: load("H1"), H2: load("H2") };
if (presetParity) {
  assert(existsSync(annual(2024)), missing(2024));
  await verifyPreset(loadPriorYear(), current);
  process.exit(0);
}
for (const [half, data] of Object.entries(current))
  evaluate(half, data, variants);
const total = (field, list = variants) =>
  list.reduce((n, v) => n + v[field], 0);
const checks = total("checks", variants.slice(0, 2)),
  minutesChecked = total("minutes", variants.slice(0, 2)),
  minuteGaps = total("gaps", variants.slice(0, 2));
assert.equal(rows.length, ledger.length);
const stops = rows.filter((x) => x.reason === "SL");
assert.equal(stops.length, 85);
console.error(
  "SL",
  stops.length,
  trace.length - 1,
  "minutes",
  minutesChecked,
  "gaps",
  minuteGaps,
);
function csv(stem, data) {
  const contents = data
    .map((r) =>
      r.map((x) => '"' + String(x).replaceAll('"', '""') + '"').join(","),
    )
    .join("\r\n");
  const path = "docs/" + stem + ".csv";
  if (existsSync(path)) {
    assert(
      read(path) === contents + "\r\n",
      path + " differs from frozen output",
    );
    return;
  }
  writeFileSync(path, contents + "\r\n");
}
function exportRows(stem, list) {
  const header = [
    "Trade ID",
    "Half",
    "Setup",
    "Family",
    "Session",
    "Normalized OR level",
    "Level",
    "Setup wick %",
    "Entry close IST",
    "Entry",
    "Initial SL",
    "1R price",
    "Risk pts",
    "Held 5m bars",
    "T1 minute IST",
    "Exit minute IST",
    "Reason",
    "Exit price",
    "MFE min pts",
    "MFE max pts",
    "MFE min R",
    "MFE max R",
    "T1 revisit next 3 full bars",
    "Net pts",
    "Same entry full T1 net pts",
    "1m stop gap adjustment pts",
  ];
  csv(stem, [
    header,
    ...list.map((t) => [
      t.id,
      t.half,
      t.setup,
      t.family,
      t.session,
      t.ratio,
      t.level.toFixed(5),
      fmt(t.wickPct),
      t.entry,
      t.entryPrice,
      t.stop,
      t.target,
      t.risk,
      t.held,
      t.booked || (t.reason === "Target" ? t.exitMinute : ""),
      t.exitMinute,
      t.reason,
      t.exitPrice,
      t.lower,
      t.upper,
      t.loR.toFixed(5),
      t.hiR.toFixed(5),
      t.revisit,
      t.net,
      Number(t.paired.toFixed(3)),
      t.gapDelta,
    ]),
  ]);
}
exportRows(out, rows);
exportRows(out + "-full-t1", dynamic);
csv(out + "-bars", trace);
const paired = rows.map((t) => ({
  ...t,
  net: t.paired,
  reason: t.booked ? "Target" : t.reason,
}));
function metrics(xs) {
  let net = 0,
    gain = 0,
    loss = 0,
    peak = 0,
    dd = 0,
    w = 0,
    l = 0;
  for (const { net: v } of xs) {
    net += v;
    peak = Math.max(net, peak);
    dd = Math.max(dd, peak - net);
    if (v > 0) {
      gain += v;
      w++;
    } else if (v < 0) {
      loss -= v;
      l++;
    }
  }
  return {
    n: xs.length,
    w,
    l,
    net,
    dd,
    pf: loss ? (gain / loss).toFixed(3) : "—",
    wr: pct(w, xs.length),
    avg: xs.length ? fmt(net / xs.length) : "—",
    win: w ? fmt(gain / w) : "—",
    loss: l ? fmt(-loss / l) : "—",
  };
}
const lines = [
  "# NIFTY 50 · Fib V3 Pine Clean · Five-minute stop and exit audit",
  "",
  "1 January – 21 December 2026 IST · 238 regular sessions · NIFTY spot points · 2 points per trade",
  "",
];
function table(header, data, output = lines) {
  const row = (r) => "| " + r.join(" | ") + " |";
  output.push(
    row(header),
    row(header.map((_, i) => (i ? "---:" : "---"))),
    ...data.map(row),
    "",
  );
}
const halves = ["H1", "H2"];
const slice = (list, h) =>
  h === "All" ? list : list.filter((x) => x.half === h);
function compare(groups) {
  table(
    [
      "Group",
      "Trades",
      "W / L",
      "Win %",
      "T1",
      "T2",
      "SL",
      "Net pts",
      "PF",
      "Max DD",
      "Avg win",
      "Avg loss",
      "Pts/trade",
    ],
    groups.map(([label, xs]) => {
      const m = metrics(xs);
      return [
        label,
        m.n,
        m.w + " / " + m.l,
        m.wr,
        count(xs, (x) => x.booked || x.reason === "Target"),
        count(xs, (x) => x.reason === "T2"),
        count(xs, (x) => x.reason === "SL"),
        fmt(m.net),
        m.pf,
        fmt(m.dd),
        m.win,
        m.loss,
        m.avg,
      ];
    }),
  );
}
function breakdown(key, items = [...new Set(rows.map(key))]) {
  const groups = items.map((k) => [k, rows.filter((t) => key(t) === k)]);
  table(
    [
      "Group",
      "Trades",
      "Win %",
      "T1",
      "T2",
      "SL",
      "H1 net",
      "H2 net",
      "Total net",
      "PF",
      "Avg risk",
      "Full T1 paired net",
    ],
    groups.map(([label, xs]) => {
      const m = metrics(xs);
      return [
        label,
        m.n,
        m.wr,
        count(xs, (x) => x.booked),
        count(xs, (x) => x.reason === "T2"),
        count(xs, (x) => x.reason === "SL"),
        ...halves.map((h) => fmt(metrics(slice(xs, h)).net)),
        fmt(m.net),
        m.pf,
        m.n ? fmt(xs.reduce((s, t) => s + t.risk, 0) / m.n) : "—",
        fmt(metrics(xs.map((t) => ({ net: t.paired }))).net),
      ];
    }),
  );
}
const m = metrics(rows),
  mp = metrics(paired),
  md = metrics(dynamic);
const key = (t) => t.entry + " " + t.setup;
const newKeys = new Set(dynamic.map(key)),
  oldKeys = new Set(rows.map(key));
const extra = dynamic.filter((t) => !oldKeys.has(key(t))),
  removed = rows.filter((t) => !newKeys.has(key(t)));
const reach = (r, k) => count(stops, (t) => t[k] >= r);
const after = stops.filter((t) => t.revisit);
const bounds = (lo, hi) => (lo === hi ? String(lo) : lo + "–" + hi);
const medianBounds = (low, high) =>
  bounds(
    fmt(median(stops.map((t) => t[low]))),
    fmt(median(stops.map((t) => t[high]))),
  );
lines.push(
  "## Exit comparison",
  "",
  "Baseline gross was " +
    fmt(m.net + 2 * m.n) +
    " points. Costs were " +
    2 * m.n +
    " points, leaving **" +
    fmt(m.net) +
    " net**. Full booking at 1R changed the same trades by " +
    fmt(mp.net - m.net) +
    " points. With positions released at 1R, the new replay produced **" +
    fmt(md.net) +
    " net**.",
  "",
  "The paired test changes exits on the original entries. The separate replay also recomputes open-position availability, the four-bar wait and daily limits. All tests use the original split plan to qualify entries. A standalone 1R plan with the current minimum net reward/risk of 1 would reject every entry because (risk − 2) / (risk + 2) is below 1.",
  "",
);
compare(
  ["All", ...halves].flatMap((h) =>
    [
      ["Split", rows],
      ["Full T1 paired", paired],
      ["Full T1 replay", dynamic],
    ].map(([k, list]) => [h + " · " + k, slice(list, h)]),
  ),
);
lines.push(
  "Paired changes improved " +
    count(rows, (t) => t.paired > t.net + 1e-6) +
    " trades, reduced " +
    count(rows, (t) => t.paired < t.net - 1e-6) +
    " and left " +
    count(rows, (t) => Math.abs(t.net - t.paired) < 1e-6) +
    " unchanged. The new replay added " +
    extra.length +
    " entries (" +
    fmt(metrics(extra).net) +
    " net) and dropped " +
    removed.length +
    " original entries. Matches use entry time and setup.",
  "",
  "## Stop diagnosis",
  "",
  "Of " +
    stops.length +
    " initial-stop exits, " +
    count(stops, (t) => !t.booked) +
    " never reached T1. Median maximum favorable excursion before the stop was **" +
    medianBounds("lower", "upper") +
    " points** or **" +
    medianBounds("loR", "hiR") +
    "R**. One R is the original entry-to-stop distance.",
  "",
);
table(
  ["Reached before SL", "Confirmed", "Possible incl. uncertain", "Confirmed %"],
  [0.25, 0.5, 0.75, 1].map((r) => [
    r + "R",
    reach(r, "loR"),
    reach(r, "hiR"),
    pct(reach(r, "loR"), stops.length),
  ]),
);
table(
  ["Time to stop", "Trades", "Share of SL", "Net pts"],
  [
    [1, 1],
    [2, 3],
    [4, 6],
    [7, Infinity],
  ].map(([a, b]) => {
    const xs = stops.filter((t) => t.held >= a && t.held <= b);
    return [
      a === 1
        ? "First 5m bar"
        : a === 7
          ? "Bar 7 onward"
          : "Bars " + a + "–" + b,
      xs.length,
      pct(xs.length, stops.length),
      fmt(metrics(xs).net),
    ];
  }),
);
lines.push(
  "On " +
    count(after, (x) => x.revisit === "Yes") +
    " of " +
    after.length +
    " stops with a full 15-minute follow-up, price touched the original T1 in the next three complete candles after the exit candle. This excludes the entire stop candle and ends by 15:15. It is a retrospective diagnostic only. A wider stop would change risk and targets.",
  "",
  "Excursion uses completed one-minute extremes and the stop minute’s open. The upper bound also allows the favorable extreme of that minute if the open did not trigger the stop. No later minute contributes. In the bar log, full OHLC can include prices after exit. Only the excursion columns are clipped to the holding period.",
  "",
  "## Baseline by exit and session",
  "",
);
compare(
  ["T2", "BE", "SL", "Time"].map((reason) => [
    reason,
    rows.filter((t) => t.reason === reason),
  ]),
);
breakdown((t) => t.session, ["Morning", "Afternoon"]);
breakdown((t) => t.side, ["CE", "PE"]);
breakdown((t) => t.session + " " + t.side);
lines.push(
  "## Opening range levels",
  "",
  "Levels are measured upward from ORL (0) to ORH (1). H−0.618 maps to 0.382 and L+0.618 maps to 0.618. RET 1.0 uses the actual tested edge. Only the winning setup label is counted. Other includes the OR open/close, prior-day and swing levels, and EMA signals.",
  "",
);
breakdown(
  (t) => t.ratio,
  ["-0.618", "0", "0.382", "0.500", "0.618", "1", "1.618", "Other"],
);
lines.push(
  "## Setup families and rejection quality",
  "",
  "FAIL is the strategy’s reversal after a failed break. FLIP trades a level that holds after a break. REJ labels a rejection. The wick split below applies only to REJ and SWEEP. It measures the lower wick for CE and upper wick for PE on the setup candle before confirmation. The 40% split is descriptive and does not change entry eligibility.",
  "",
);
breakdown((t) => t.family, [...new Set(rows.map((t) => t.family))].sort());
compare(
  ["REJ", "SWEEP"].flatMap((f) =>
    [false, true].map((strong) => [
      f + (strong ? " ≥40%" : " <40%"),
      rows.filter((t) => t.family === f && t.wickPct >= 40 === strong),
    ]),
  ),
);
lines.push(
  "## Monthly results",
  "",
  "January through June form H1. H2 ends 21 December. Each row resets drawdown to zero. Net points and averages use unrounded trades. PF divides positive net points by absolute negative net points.",
  "",
);
breakdown((t) => t.entry.slice(0, 7));
lines.push(
  "## Verification and limits",
  "",
  "- [Pinned archive](https://github.com/technovusin/nifty50-historical-data/tree/181fa5769d0139ec134d6c30619b8b03399e7a15/1min) checked against file hashes, IST timestamps and 0.05 tick grid. Each half used 119 scored sessions plus four prior warm-up sessions. VWAP Auto received no volume.",
  "- All " +
    rows.length +
    " baseline trades matched the existing CSV across every field. Both engines matched forward-only iteration and " +
    checks +
    " truncated replays combined, covering session closes and one pre-entry checkpoint per active month. No lookahead detected at tested cuts.",
  "- Independently walked " +
    minutesChecked +
    " held one-minute bars across both replays. T1, next-bar breakeven, exit ordering and net matched. Zero unresolved stop/target conflicts. Within-bar opens through a stop occurred " +
    minuteGaps +
    " times across both runs. Execution preserves the five-minute stop price inside the candle. No additional slippage is modeled.",
  "- Trade and bar timestamps use IST. Exit minute denotes the start of the containing minute. Time exits use its close. The bar trace covers " +
    (trace.length - 1) +
    " held five-minute bars on all " +
    stops.length +
    " initial-stop trades.",
  "- Both halves have already been inspected. These results are exploratory. Small subgroups are especially uncertain. Spot points do not represent option premium returns. Live broker and TradingView parity remain unverified.",
  "",
  "Run `node scripts/fib-v3-pine-clean-audit.mjs` from the project root. The full T1 experiment is compiled in memory and leaves the app preset unchanged.",
  "",
  "[Original report](" +
    base +
    ".md) · [Trade audit](" +
    out +
    ".csv) · [Stop bar trace](" +
    out +
    "-bars.csv) · [Full T1 replay](" +
    out +
    "-full-t1.csv)",
  "",
);
lines.push(
  "## Stop gap sensitivity",
  "",
  "This check substitutes the first available minute open where a stop was crossed between minutes inside a five-minute candle. It holds all entries fixed. Repeated trades across replays count once in each replay.",
  "",
);
table(
  [
    "Replay",
    "Trade ID",
    "Exit minute IST",
    "5m net",
    "Change",
    "Adjusted trade net",
  ],
  [
    ["Split", rows],
    ["Full T1", dynamic],
  ].flatMap(([name, xs]) =>
    xs
      .filter((x) => x.gapDelta)
      .map((x) => [
        name,
        x.id,
        x.exitMinute,
        fmt(x.net),
        fmt(x.gapDelta),
        fmt(x.net + x.gapDelta),
      ]),
  ),
);
const adjusted = (xs) => fmt(xs.reduce((n, x) => n + x.net + x.gapDelta, 0));
lines.push(
  "Adjusted total net was " +
    adjusted(rows) +
    " for the split and " +
    adjusted(dynamic) +
    " for the full T1 replay.",
  "",
);
const combinedRuns = variants.slice(-2);
const best = combinedRuns.reduce((a, b) =>
  metrics(b.trades).net > metrics(a.trades).net ? b : a,
);
const bestStem = base + "-ablation-best";
exportRows(bestStem, best.trades);
lines.push(
  "## In-memory ablation benchmark",
  "",
  "Each variant starts from the same warm-up per half. Setup filters run before ranking. Full T1 retains the original split-plan entry test. One entry per session resets at noon and on each new date. Core allows SWEEP, LH, PRE and only REJ with a directional setup wick of at least 40%. Prune excludes KEY, FAIL, RET, EMA21 and HL. Combined A applies Core, one per session and no morning CE. Combined B adds the six-bar exit.",
  "",
  "The first held bar starts at entry confirmation. Minute fills precede a time-stop at the sixth or eighth completed candle close, with 15:15 square-off taking precedence. All scores retain the original gap convention and include 2 points per trade. Average risk excludes costs. Drawdown resets per row. H2 ends on 21 December.",
  "",
);

table(
  [
    "Variant",
    "Trades",
    "W / L",
    "Win %",
    "Net pts",
    "PF",
    "Max DD",
    "Avg risk",
    "Pts/trade",
  ],
  ["All", ...halves].flatMap((h) =>
    variants.map((v) => {
      const list = slice(v.trades, h),
        stats = metrics(list);
      return [
        h + " · " + v.name,
        stats.n,
        stats.w + " / " + stats.l,
        stats.wr,
        fmt(stats.net),
        stats.pf,
        fmt(stats.dd),
        list.length ? fmt(total("risk", list) / list.length) : "—",
        stats.avg,
      ];
    }),
  ),
);
lines.push("### Monthly breakdown", "");
table(
  [
    "Month",
    "A trades",
    "A win %",
    "A net pts",
    "B trades",
    "B win %",
    "B net pts",
  ],
  Array.from({ length: 12 }, (_, i) => {
    const month = "2026-" + String(i + 1).padStart(2, "0");
    return [
      month,
      ...combinedRuns.flatMap((v) => {
        const stats = metrics(
          v.trades.filter((t) => t.entry.startsWith(month)),
        );
        return [stats.n, stats.wr, fmt(stats.net)];
      }),
    ];
  }),
);
lines.push(
  "[" +
    best.name +
    " ledger](" +
    bestStem +
    ".csv) ranked first among the two combined runs by full-period net. These variants were designed after reviewing both halves, so this is exploratory.",
  "",
  "Forward-only iteration matched the full runs. " +
    total("checks") +
    " prefix replays matched and " +
    total("minutes") +
    " held minutes were independently checked across the ten variants. No unresolved stop/target ordering conflicts.",
  "",
);
const previousReport = "docs/" + out + ".md";
if (!existsSync(previousReport))
  writeFileSync(previousReport, lines.join("\n"));
else
  assert.equal(
    read(previousReport).replaceAll("\r\n", "\n"),
    lines.join("\n"),
    "Original report changed",
  );

// Frozen calendar from NSE/CMTR/65587. Drop the Saturday Budget and Muhurat
// sessions. Validate complete sessions before aggregating, without filling gaps.
function loadPriorYear() {
  const holidays = new Set(
    "02-26 03-14 03-31 04-10 04-14 04-18 05-01 08-15 08-27 10-02 10-21 10-22 11-05 12-25"
      .split(" ")
      .map((md) => "2025-" + md),
  );
  const dates = [];
  for (
    let i = Date.UTC(2024, 11, 26);
    i < Date.UTC(2026, 0, 1);
    i += 86400000
  ) {
    const dt = new Date(i),
      d = dt.toISOString().slice(0, 10);
    if (dt.getUTCDay() % 6 !== 0 && !holidays.has(d)) dates.push(d);
  }
  assert.equal(dates.length, 4 + 247);
  assert.equal(dates[4], "2025-01-01");
  const minutes = new Map(),
    special = { "2025-02-01": 0, "2025-10-21": 0 };
  const expected = new Set(dates);
  assert.equal(read(archive + "revision.txt").trim(), revision);
  for (const [year, hash] of [
    [2024, "35e0c5727c29b50e54c91ca756126c1697adb557"],
    [2025, "718e4dae9170d8e623f04b27086e84e85c2e5230"],
  ]) {
    const buf = readFileSync(annual(year));
    assert.equal(
      createHash("sha1")
        .update("blob " + buf.length + "\0")
        .update(buf)
        .digest("hex"),
      hash,
      "Pinned CSV changed for " + year,
    );
    const [header, ...records] = buf.toString().trim().split(/\r?\n/);
    assert.equal(header, header1m);
    for (const line of records) {
      const [epoch, stamp, ...fields] = line.split(","),
        d = stamp.slice(0, 10);
      if (d < dates[0]) continue;
      const t = Number(epoch);
      assert.equal(stamp, dateTime(t));
      if (Object.hasOwn(special, d)) {
        special[d]++;
        continue;
      }
      assert(expected.has(d) && !minutes.has(t) && t % 60 === 0, stamp);
      const [o, h, l, c] = fields.map((x) => {
        const q = ticks(+x);
        assert(Math.abs(q - 20 * Number(x)) < 1e-6, "Off-grid " + stamp);
        return q;
      });
      assert(l > 0 && l <= Math.min(o, c) && h >= Math.max(o, c), stamp);
      minutes.set(t, { t, o, h, l, c });
    }
  }
  assert.deepEqual(Object.values(special), [375, 60]);
  assert.equal(minutes.size, dates.length * 375);
  const bars = dates.flatMap((d) => {
    const open = Date.parse(d + "T09:15:00+05:30") / 1000;
    return Array.from({ length: 75 }, (_, i) => {
      const t = open + i * 300;
      const ms = Array.from({ length: 5 }, (_, k) => {
        const m = minutes.get(t + 60 * k);
        assert(m, "Missing " + when(t + 60 * k));
        return m;
      });
      return {
        i,
        t,
        d,
        o: ms[0].o,
        h: Math.max(...ms.map((m) => m.h)),
        l: Math.min(...ms.map((m) => m.l)),
        c: ms[4].c,
      };
    });
  });
  function period(start, end) {
    const from = dates.indexOf(start),
      to = dates.indexOf(end) + 1;
    assert(from >= 4 && to > from);
    return {
      start,
      dates: dates.slice(from, to),
      bars: bars.slice(75 * (from - 4), 75 * to),
      minutes,
    };
  }
  return {
    H1: period("2025-01-01", "2025-06-30"),
    H2: period("2025-07-01", "2025-12-31"),
  };
}

// Weekly cycle includes the monthly expiry week. Never infer an exchange
// holiday from a gap in market data. Require the official dates to be present.
function expiryCalendar(days) {
  const valid = new Set(days);
  const holidays = new Set(
    "03-03 03-31 04-14 10-20 11-10 11-24".split(" ").map((d) => "2026-" + d),
  );
  const expiry = new Set(),
    shifted = [];
  for (
    let t = Date.UTC(2026, 0, 6);
    t <= Date.UTC(2026, 11, 21);
    t += 7 * 86400000
  ) {
    const tue = new Date(t).toISOString().slice(0, 10);
    let actual = tue;
    if (holidays.has(tue)) {
      assert(!valid.has(tue));
      actual = new Date(t - 86400000).toISOString().slice(0, 10);
      shifted.push(actual);
    }
    assert(valid.has(actual), actual + " missing from regular sessions");
    expiry.add(actual);
  }
  assert.equal(expiry.size, 50);
  assert.equal(shifted.length, 6);
  return { expiry, shifted };
}
const combo2 = { name: "Combo 2", one: true, core: true };
const combo2Split = { ...combo2, name: "Combo 2 · Split", split: true };
const specs = [
  { name: "Baseline · Split", split: true },
  { name: "Full T1 · Replay" },
  { name: "Combo 1", one: true, cap: 6 },
  combo2,
];
function stressRuns(dataset, costs, policies = specs) {
  const runs = policies.flatMap((spec) =>
    costs.map((cost) => ({
      ...spec,
      cost,
      validation: true,
      trades: [],
      minutes: 0,
      gaps: 0,
      checks: 0,
    })),
  );
  for (const [h, data] of Object.entries(dataset)) evaluate(h, data, runs);
  return runs;
}
const stress = stressRuns(current, [2, 3, 4]);
for (const [i, xs] of [rows, dynamic].entries()) {
  const ref = stress.find((v) => v.name === specs[i].name && v.cost === 2);
  // Post-stop revisits are retrospective and excluded from validation.
  assert.deepEqual(
    ref.trades,
    xs.map((trade) => ({ ...trade, revisit: "" })),
  );
}
const priorData = existsSync(annual(2024)) ? loadPriorYear() : null;
const prior = priorData ? stressRuns(priorData, [2, 3]) : [];
const { expiry, shifted } = expiryCalendar([
  ...current.H1.dates,
  ...current.H2.dates,
]);
const validation = [
  "# Fib V3 Pine Clean · Validation & Stress-Test",
  "",
  "NIFTY 50 spot, five-minute signals and one-minute execution in IST. The 2026 window covers 238 regular sessions from 1 January through 21 December. Combo 1 uses full T1, a six-bar time-stop and one trade per morning or afternoon. Combo 2 uses full T1, the same session limit, SWEEP, LH, PRE and REJ with at least 40% directional setup wick. Morning CE remains enabled in both.",
  "",
  "## Cost and slippage stress",
  "",
  "Costs are flat index points per completed trade. Each cost enters the original split-plan reward/risk gate, daily limits and realized P&L. Full T1 replaces the exit after eligibility. The fixed gap convention is unchanged. PF and drawdown use net closed trades in chronological order.",
  "",
];
const show = (head, body) => table(head, body, validation);
show(
  [
    "Variant",
    "Cost/trade",
    "Trades",
    "Win %",
    "H1 Net",
    "H2 Net",
    "Total Net",
    "PF",
    "Max DD",
    "Pts/trade",
  ],
  stress.map((v) => {
    const s = metrics(v.trades);
    const parts = halves.map((h) => metrics(slice(v.trades, h)).net);
    assert(Math.abs(s.net - parts[0] - parts[1]) < 1e-7);
    return [
      v.name,
      v.cost,
      s.n,
      s.wr,
      ...parts.map(fmt),
      fmt(s.net),
      s.pf,
      fmt(s.dd),
      s.avg,
    ];
  }),
);
validation.push(
  "## Expiry versus non-expiry",
  "",
  "[NSE expiry rule](https://www.nseindia.com/static/products-services/equity-derivatives-nifty50) and [2026 F&O holidays](https://nsearchives.nseindia.com/content/circulars/FAOP71777.pdf) give 50 Tuesday-cycle expiries including monthly weeks. Holiday expiries shifted to " +
    shifted.join(", ") +
    ". Classification uses the entry date. Paired fields show the 2-point run first and the 3-point run second.",
  "",
);
const both = (a, b) => a + " / " + b;
show(
  [
    "Variant",
    "Day Type",
    "Trades",
    "Win %",
    "Net pts (2pt)",
    "Net pts (3pt)",
    "PF",
    "Pts/trade",
  ],
  specs.slice(2).flatMap(({ name }) =>
    [true, false].map((isExpiry) => {
      const [a, b] = [2, 3].map((cost) =>
        metrics(
          stress
            .find((v) => v.name === name && v.cost === cost)
            .trades.filter(
              (t) => expiry.has(t.entry.slice(0, 10)) === isExpiry,
            ),
        ),
      );
      return [
        name,
        isExpiry ? "Expiry" : "Non-expiry",
        both(a.n, b.n),
        both(a.wr, b.wr),
        fmt(a.net),
        fmt(b.net),
        both(a.pf, b.pf),
        both(a.avg, b.avg),
      ];
    }),
  ),
);
validation.push("## 2025 OOS versus 2026", "");
if (prior.length) {
  validation.push(
    "The [pinned archive](https://github.com/technovusin/nifty50-historical-data/tree/" +
      revision +
      "/1min) provided 247 regular sessions for 1 January to 31 December 2025. The [2025 calendar](https://nsearchives.nseindia.com/content/circulars/CMTR65587.pdf) excludes the Saturday Budget and Muhurat sessions. Four regular sessions precede each half in both years, starting with 26, 27, 30 and 31 December 2024. No volume or synthetic minutes were used. This is a historical holdout against rules researched on 2026. The last four 2025 sessions previously supplied 2026 warm-up only. The periods differ in length.",
    "",
  );
  show(
    [
      "Variant",
      "Cost/trade",
      "Period",
      "Trades",
      "Win %",
      "Net pts",
      "PF",
      "Max DD",
      "Pts/trade",
    ],
    prior.flatMap((v) => {
      const ref = stress.find((w) => w.name === v.name && w.cost === v.cost);
      return [v, ref].map((run, i) => {
        const s = metrics(run.trades);
        return [
          v.name,
          v.cost,
          i ? "2026" : "2025 OOS",
          s.n,
          s.wr,
          fmt(s.net),
          s.pf,
          fmt(s.dd),
          s.avg,
        ];
      });
    }),
  );
} else
  validation.push(
    "2025 OOS skipped because the prior warm-up is unavailable. " +
      missing(2024),
    "",
  );
const allRuns = [...stress, ...prior];
validation.push(
  "## Execution checks",
  "",
  allRuns.length * 2 +
    " independent half-year replays matched forward-only iteration. " +
    total("checks", allRuns) +
    " month-end and pre-entry prefixes matched. The independent tick-based audit checked " +
    total("minutes", allRuns) +
    " held minutes over " +
    allRuns.reduce((n, v) => n + v.trades.length, 0) +
    " trades with zero unresolved stop/target conflicts. The 2026 reference runs at 2 points matched the original ledgers. Gross-to-net stress uses a flat cost, without an order book or option premium model.",
  "",
);
const validationPath = "docs/" + base + "-validation.md";
if (!existsSync(validationPath))
  writeFileSync(validationPath, validation.join("\n"));
else
  assert.equal(
    read(validationPath).replaceAll("\r\n", "\n"),
    validation.join("\n"),
    "Original validation changed",
  );

// Reuse the independently replayed full-T1 runs. Split must manage its own
// positions because a longer hold may affect afternoon eligibility.
const comparison = [
  "# Fib V3 Pine Clean · Validation & Stress-Test · Combo 2 exits",
  "",
  "NIFTY 50 spot points after costs. One entry per morning and afternoon, with morning CE enabled. SWEEP, LH, PRE and REJ with a directional setup wick of at least 40% use the original entry checks.",
  "",
  "Full T1 closes at 1R. Split books half at 1R and half at 2R. After T1, a close at least one tick in favor activates breakeven from the next bar. T1 counts bookings including trades that subsequently reach T2. SL counts initial-stop exits including adverse gaps there. Breakeven and time exits are excluded from SL.",
  "",
];
if (!priorData) comparison.push(missing(2024), "");
const exitRows = [],
  exitRuns = [];
for (const [period, dataset, reference] of [
  ["2025 OOS", priorData, prior],
  ["2026", current, stress],
]) {
  if (!dataset) continue;
  const splits = stressRuns(dataset, [2, 3], [combo2Split]);
  for (const split of splits) {
    const full = reference.find(
      (v) => v.name === combo2.name && v.cost === split.cost,
    );
    assert(full);
    for (const v of [full, split]) {
      const xs = v.trades,
        s = metrics(xs);
      const t1 = count(xs, (t) => t.booked || t.reason === "Target");
      const t2 = count(xs, (t) => t.reason === "T2");
      const sl = count(xs, (t) => t.initialStopExit);
      assert(xs.every((t) => t.reason !== "T2" || t.booked));
      assert(v.split || (t2 === 0 && xs.every((t) => !t.booked)));
      exitRuns.push({ ...v, period });
      exitRows.push([
        v.split ? v.name : "Combo 2 · Full T1",
        v.cost,
        period,
        s.n,
        s.wr,
        t1,
        t2,
        sl,
        fmt(s.net),
        s.pf,
        fmt(s.dd),
        s.avg,
      ]);
      console.error(
        period,
        v.name,
        v.cost,
        "exit reasons",
        Object.fromEntries(
          [...new Set(xs.map((t) => t.reason))].map((reason) => [
            reason,
            count(xs, (t) => t.reason === reason),
          ]),
        ),
      );
    }
  }
}
table(
  [
    "Variant",
    "Cost/trade",
    "Period",
    "Trades",
    "Win %",
    "T1",
    "T2",
    "SL",
    "Net pts",
    "PF",
    "Max DD",
    "Pts/trade",
  ],
  exitRows,
  comparison,
);
comparison.push(
  "2026 covers 1 January through 21 December. Each half uses four prior warm-up sessions. The comparison passed " +
    total("checks", exitRuns) +
    " prefix checks and independent verification of " +
    total("minutes", exitRuns) +
    " held minutes. No unresolved stop/target conflicts.",
  "",
  "[Validation methods and data sources](" + base + "-validation.md)",
  "",
);
const exitPath = "docs/" + base + "-combo2-exits.md";
if (!existsSync(exitPath)) writeFileSync(exitPath, comparison.join("\n"));
else
  assert.equal(
    read(exitPath).replaceAll("\r\n", "\n"),
    comparison.join("\n"),
    "Original exit comparison changed",
  );

const trendReport = [
  "# Fib V3 Pine Clean · Combo 2 · 15m EMA trend filters",
  "",
  "NIFTY 50 spot points after costs. The 2025 historical holdout covers January through December. The 2026 sample ends on 21 December. Each half starts with four warm-up sessions. Each exit and filter runs independently with the same Combo 2 entry rules, session limits and one-minute execution.",
  "",
  "Three consecutive five-minute candles form a 15-minute candle. EMAs start at the first completed close of each warm-up and carry across regular sessions. At confirmation, EMA20 compares the five-minute entry close with the latest completed 15-minute EMA20. EMA9/21 compares the two completed EMAs. CE requires strictly above and PE strictly below. A candle closing exactly at confirmation is included.",
  "",
];
if (!priorData) trendReport.push(missing(2024), "");
const trendRuns = [...exitRuns];
let checkedCloses = 0;
const filteredPolicies = [combo2Split, combo2].flatMap((spec) =>
  [ema20Filter, crossFilter].map((filter) => ({
    ...spec,
    filter,
    name: spec.name + " · " + filter,
  })),
);
for (const [period, data] of [
  ["2025 OOS", priorData],
  ["2026", current],
]) {
  if (!data) continue;
  for (const half of Object.values(data)) checkedCloses += checkTrend(half);
  for (const v of stressRuns(data, [2, 3], filteredPolicies))
    trendRuns.push({ ...v, period });
}
const filterOrder = [undefined, ema20Filter, crossFilter];
trendRuns.sort(
  (a, b) =>
    a.period.localeCompare(b.period) ||
    a.cost - b.cost ||
    Number(!!b.split) - Number(!!a.split) ||
    filterOrder.indexOf(a.filter) - filterOrder.indexOf(b.filter),
);
table(
  [
    "Exit",
    "Filter",
    "Cost/trade",
    "Period",
    "Trades",
    "Win %",
    "Net pts",
    "PF",
    "Max DD",
    "Pts/trade",
  ],
  trendRuns.map((v) => {
    const s = metrics(v.trades);
    return [
      v.split ? "Split" : "Full T1",
      v.filter ?? "No Filter",
      v.cost,
      v.period,
      s.n,
      s.wr,
      fmt(s.net),
      s.pf,
      fmt(s.dd),
      s.avg,
    ];
  }),
  trendReport,
);
trendReport.push(
  "All " +
    total("checks", trendRuns) +
    " truncated replay checks matched. EMA availability and values matched an independent one-minute reference at " +
    checkedCloses +
    " five-minute closes including warm-up. Forward-only iteration matched all runs. The execution audit verified " +
    total("minutes", trendRuns) +
    " held minutes with no unresolved stop/target ordering.",
  "",
  "[Original exit comparison](" +
    base +
    "-combo2-exits.md) · [Data and validation](" +
    base +
    "-validation.md)",
  "",
);
writeFileSync("docs/" + base + "-combo2-15m-ema.md", trendReport.join("\n"));
console.log(trendReport.join("\n"));
