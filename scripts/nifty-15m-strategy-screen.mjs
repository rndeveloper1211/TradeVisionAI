// Save as: scripts/nifty-5m-strategy-screen.mjs
// Run from repository root:
//   node scripts/nifty-5m-strategy-screen.mjs h1
//   node scripts/nifty-5m-strategy-screen.mjs h2
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const source = ".tools/fib-v3-oos-source/";
const revision = "181fa5769d0139ec134d6c30619b8b03399e7a15";
const blobs = {
  2025: "718e4dae9170d8e623f04b27086e84e85c2e5230",
  "2026-01": "2c661e9963fc3a9c3f3b7a8c5ec4f6dc8f1ccbef",
  "2026-02": "f51837712278327078e72b15c6f2d4858e7d6a82",
  "2026-03": "ac818479d8c8cea5c95c5f30391cf241cab7c7b4",
  "2026-04": "2d4ec19a95d8f085b8a58efb1df4cc3b6273a46b",
  "2026-05": "35284f5569d857a067e7dbdf37d1aaccac1028fa",
  "2026-06": "bc47bf490a60c4a4e0c7fd03beb4b3a1ad3b1137",
  "2026-07": "b429b8a4533b53cb498719e6db74b6a113a1d1b1",
  "2026-08": "2c4cd9a549faaa604c9dc64650241b25f561463c",
  "2026-09": "912de3a5c4ce8374a6463436597fe614e55832a3",
  "2026-10": "b2791d11cf0ee89d57bbb33c9cb8f6dfcd969f14",
  "2026-11": "db92a8c2918a47569ef6a006af141626b15c9a97",
  "2026-12": "0a46d33d3d4cd4a653f475aa423712fe638d5c10",
};
const holidays = new Set(
  "01-15 01-26 03-03 03-26 03-31 04-03 04-14 05-01 05-28 06-26 09-14 10-02 10-20 11-10 11-24"
    .split(" ")
    .map((d) => "2026-" + d),
);
const specials = { "2026-02-01": 375, "2026-11-08": 55 };
const halfDates = {
  H1: ["2025-12-26", "2026-01-01", "2026-06-30"],
  H2: ["2026-06-24", "2026-07-01", "2026-12-21"],
};
const plans = [
  { id: "S1", name: "S1_5m_ORB_Trend", r: 1.5 },
  { id: "S2", name: "S2_5m_Sweep_Reversal", r: 1.5 },
  { id: "S3", name: "S3_5m_EMA_Pullback", r: 1.5 },
  { id: "S1-2R", name: "S1_5m_ORB_Trend", r: 2 },
];
const ticks = 20,
  cost = 2 * ticks,
  step = 300; // 5-minute bars (300s)

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const dateTime = (t) => new Date((t + 19800) * 1000).toISOString().slice(0, 19);
const startOf = (d) => Date.parse(d + "T09:15:00+05:30") / 1000;
const raw = (file) => readFileSync(file, "utf8").trim();
const check = (b) =>
  assert(b.h >= Math.max(b.c, b.o) && b.l <= Math.min(b.c, b.o) && b.l > 0);

function load(half) {
  const [first, start, last] = halfDates[half];
  const expected = [],
    seenSpecial = {},
    minutes = new Map(),
    files = [];
  assert.equal(raw(source + "revision.txt"), revision);
  for (let t = Date.parse(first); t <= Date.parse(last); t += 86400000) {
    const dt = new Date(t),
      d = dt.toISOString().slice(0, 10);
    if (dt.getUTCDay() % 6 !== 0 && !holidays.has(d)) expected.push(d);
  }
  const warm = expected.filter((d) => d < start),
    dates = expected.filter((d) => d >= start);
  assert.equal(warm.length, 4);
  assert.equal(dates.length, 119);
  const needed = new Set(
    expected.map((d) => (d.startsWith("2025") ? "2025" : d.slice(0, 7))),
  );
  for (const month of needed) {
    const file = "NIFTY50_1min_" + month + ".csv";
    const buf = readFileSync(source + file);
    const blob = createHash("sha1")
      .update("blob " + buf.length + "\0")
      .update(buf)
      .digest("hex");
    assert.equal(blob, blobs[month], file + " differs from pinned source");
    files.push(file);
    const [head, ...rows] = buf.toString().trim().split(/\r?\n/);
    assert.equal(
      head,
      "Epoch,Timestamp,Open,High,Low,Close" +
        (month === "2025" ? "" : ",Volume"),
    );
    for (const line of rows) {
      const [epoch, label, ...fields] = line.split(","),
        d = label.slice(0, 10);
      if (d < first || d > last) continue;
      const t = Number(epoch);
      assert.equal(label, dateTime(t));
      assert.equal(t % 60, 0);
      if (d in specials) {
        seenSpecial[d] = (seenSpecial[d] ?? 0) + 1;
        continue;
      }
      assert(
        expected.includes(d) && t >= startOf(d) && t < startOf(d) + 22500,
        label,
      );
      assert(!minutes.has(t), "Duplicate minute " + label);
      const [o, h, l, c] = fields.slice(0, 4).map((x) => {
        const q = Number(x) * ticks;
        assert(Math.abs(q - Math.round(q)) < 1e-6, "Off-grid " + line);
        return Math.round(q);
      });
      const b = { t, o, h, l, c };
      check(b);
      minutes.set(t, b);
    }
  }
  for (const [d, n] of Object.entries(specials))
    if (d >= first && d <= last) assert.equal(seenSpecial[d], n);
  assert.equal(minutes.size, expected.length * 375);

  // 75 five-minute bars per regular session (09:15 to 15:30)
  const bars = expected.flatMap((d) =>
    Array.from({ length: 75 }, (_, i) => {
      const t = startOf(d) + i * step;
      const bucket = Array.from({ length: 5 }, (_, k) => {
        const m = minutes.get(t + 60 * k);
        assert(m, "Missing minute " + dateTime(t + 60 * k));
        return m;
      });
      return {
        d,
        t,
        i,
        o: bucket[0].o,
        h: Math.max(...bucket.map((x) => x.h)),
        l: Math.min(...bucket.map((x) => x.l)),
        c: bucket.at(-1).c,
      };
    }),
  );
  return {
    dates,
    warm,
    start,
    bars,
    minutes,
    files,
    seenSpecial,
    excluded: [...holidays].filter((d) => d >= start && d <= last),
  };
}

function indicators() {
  let last,
    atr,
    sum = 0,
    n = 0,
    e9,
    e20,
    e21;
  const ema = (old, c, p) =>
    old === undefined ? c : old + (2 * (c - old)) / (p + 1);
  return (b) => {
    const tr = Math.max(
      b.h - b.l,
      Math.abs(b.h - (last ?? b.c)),
      Math.abs(b.l - (last ?? b.c)),
    );
    last = b.c;
    if (++n <= 14) {
      sum += tr;
      if (n === 14) atr = sum / 14;
    } else atr += (tr - atr) / 14;
    e9 = ema(e9, b.c, 9);
    e20 = ema(e20, b.c, 20);
    e21 = ema(e21, b.c, 21);
    return { atr, e9, e20, e21 };
  };
}

function sweep(b, or, pd) {
  const range = b.h - b.l;
  if (!range) return;
  const upWick = 5 * (b.h - Math.max(b.c, b.o)) >= 2 * range;
  const downWick = 5 * (Math.min(b.c, b.o) - b.l) >= 2 * range;
  const upper =
    upWick &&
    [
      ["PDH", pd.h],
      ["ORH", or.h],
    ].find(([, v]) => b.h > v && b.c < v);
  const lower =
    downWick &&
    [
      ["PDL", pd.l],
      ["ORL", or.l],
    ].find(([, v]) => b.l < v && b.c > v);
  if (Boolean(upper) === Boolean(lower)) return;
  return upper
    ? { s: -1, key: upper[0], trigger: b.l - 1, stop: b.h + 1 }
    : { s: 1, key: lower[0], trigger: b.h + 1, stop: b.l - 1 };
}

function entry(id, b, ind, or, p1, p2) {
  if (id === "S3") {
    if (!p1 || !p2) return;
    const { e9, e21 } = ind;
    const s = e9 > e21 ? 1 : e9 < e21 ? -1 : 0;
    if (!s || s * (b.c - or.o) <= 0 || s * (b.c - b.o) <= 0) return;
    if (
      s * (p1.c - p1.o) <= 0 ||
      s * (p1.c - p1.fast) <= 0 ||
      s * (p1.c - (s === 1 ? p2.h : p2.l)) <= 0
    )
      return;
    if (b.l > Math.max(e9, e21) || b.h < Math.min(e9, e21)) return;
    return { s, key: "EMA9-21", stop: s === 1 ? b.l - 1 : b.h + 1 };
  }
  const mid = Math.round((or.h + or.l) / 2);
  if (b.c > or.h && b.c > ind.e20)
    return { s: 1, key: "ORH", stop: Math.max(b.l, mid) };
  if (b.c < or.l && b.c < ind.e20)
    return { s: -1, key: "ORL", stop: Math.min(b.h, mid) };
}

function openTrade(plan, sig, price, bar) {
  const { s, stop, atr, key, signal, trigger } = sig;
  const risk = s * (price - stop);
  if (!(risk > 0 && risk <= 50 * ticks && risk <= 1.5 * atr + 1e-9)) return;
  return {
    id: plan.id,
    d: bar.d,
    signal,
    trigger,
    s,
    key,
    entry: price,
    stop,
    risk,
    atr,
    target: Math.round(price + s * plan.r * risk),
  };
}

function finish(a, b, isTrigger) {
  const { s, entry, stop, target } = a;
  const gap = !isTrigger && s * (b.o - stop) <= 0;
  const atTarget = !isTrigger && s * (b.o - target) >= 0;
  const sl = s === 1 ? b.l <= stop : b.h >= stop;
  const tp = s === 1 ? b.h >= target : b.l <= target;
  // i = 71 is 15:10-15:15 bar
  const reason = gap
    ? "SL"
    : atTarget
      ? "TP"
      : sl
        ? "SL"
        : tp
          ? "TP"
          : b.i === 71
            ? "EOD"
            : undefined;
  if (!reason) return;
  const exit = gap
    ? b.o
    : reason === "SL"
      ? stop
      : reason === "TP"
        ? target
        : b.c;
  const gross = s * (exit - entry);
  return {
    ...a,
    exit,
    reason,
    bar: b.t,
    gross,
    net: gross - cost,
    conflict: !gap && !atTarget && sl && tp,
    entryBarStop: isTrigger && sl,
  };
}

function replay(feed, start) {
  const update = indicators(),
    events = [],
    trades = [];
  let day, or, pd, p1, p2, pending, states, sweepState;
  for (const b of feed) {
    const ind = update(b),
      signal = b.t + step;
    if (b.i === 0) {
      pd = day;
      day = { h: b.h, l: b.l };
      or = { o: b.o, h: b.h, l: b.l }; // 15m OR starts at 09:15
      p1 = p2 = pending = undefined;
      states = plans.map((plan) => ({ plan, done: false }));
      sweepState = states.find(({ plan }) => plan.id === "S2");
    } else if (b.i <= 2) {
      // Build 15m Opening Range (09:15-09:30 -> bars 0, 1, 2)
      or.h = Math.max(or.h, b.h);
      or.l = Math.min(or.l, b.l);
    }
    day.h = Math.max(day.h, b.h);
    day.l = Math.min(day.l, b.l);

    if (b.d >= start && b.i < 72) {
      for (const state of states) {
        if (state.done) continue;
        const { plan } = state;
        let filled = false;
        if (!state.active && plan.id === "S2" && pending) {
          const { s, trigger } = pending;
          if (s === 1 ? b.h >= trigger : b.l <= trigger) {
            const price =
              s === 1 ? Math.max(trigger, b.o) : Math.min(trigger, b.o);
            state.active = openTrade(plan, pending, price, b);
            if (state.active) {
              filled = true;
              events.push(state.active);
            }
          }
        }
        if (state.active) {
          const closed = finish(state.active, b, filled);
          if (closed) {
            events.push(closed);
            trades.push(closed);
            state.done = true;
          }
        } else if (plan.id !== "S2" && b.i >= 3 && b.i <= 53) {
          // 09:35 through 13:45 closes (after 15m OR completes)
          const pick = entry(plan.id, b, ind, or, p1, p2);
          if (pick) {
            state.active = openTrade(
              plan,
              { ...pick, signal, atr: ind.atr },
              b.c,
              b,
            );
            if (state.active) events.push(state.active);
          }
        }
      }
      pending = undefined;
      if (b.i >= 2 && b.i < 53 && !sweepState.done && !sweepState.active) {
        const pick = sweep(b, or, pd);
        if (pick) {
          pending = { ...pick, signal, atr: ind.atr };
          events.push(pending);
        }
      }
    }
    p2 = p1;
    p1 = { o: b.o, c: b.c, h: b.h, l: b.l, fast: ind.e9 };
  }
  return { trades, events };
}

function audit(t, minutes) {
  const { s, stop, target, trigger, entry } = t;
  let fill,
    preStop = false,
    seen = 0,
    entryJump = 0;
  const end = startOf(t.d) + 6 * 3600;
  for (let k = t.signal; k < end; k += 60) {
    const b = minutes.get(k);
    assert(b);
    const high = s === 1 ? b.h : -b.l,
      low = s === 1 ? b.l : -b.h;
    let intraminute = false;
    if (fill === undefined) {
      if (trigger !== undefined) {
        assert(k < t.signal + step);
        if (high < s * trigger) {
          if (low <= s * stop) preStop = true;
          continue;
        }
        intraminute = s * b.o < s * trigger;
        const theoretical =
          s * Math.max(s * minutes.get(t.signal).o, s * trigger);
        assert.equal(theoretical, entry);
        entryJump = Math.max(0, s * (b.o - entry));
      } else assert.equal(minutes.get(t.signal - 60).c, entry);
      fill = k;
    }
    seen++;
    const openingBar = (k - t.signal) % step === 0;
    const openSL = !intraminute && s * b.o <= s * stop;
    const openTP = !intraminute && s * b.o >= s * target;
    const hitSL = low <= s * stop,
      hitTP = high >= s * target;
    if (!hitSL && !hitTP && k + 60 !== end) continue;
    const uncertain =
      !openSL &&
      !openTP &&
      hitSL &&
      (hitTP || (intraminute && s * b.c > s * stop));
    const why = openTP ? "TP" : hitSL ? "SL" : hitTP ? "TP" : "EOD";
    const px =
      why === "TP"
        ? target
        : why === "EOD"
          ? b.c
          : openSL && openingBar
            ? b.o
            : stop;
    const jump = openSL && !openingBar ? Math.max(0, s * (stop - b.o)) : 0;
    return {
      fill,
      k,
      why,
      px,
      net: s * (px - entry) - cost,
      seen,
      preStop,
      uncertain,
      entryJump,
      jump,
    };
  }
  throw Error("Missing exit on " + t.d);
}

function stats(rows, isAudit = false) {
  let equity = 0,
    peak = 0,
    dd = 0,
    gain = 0,
    loss = 0,
    w = 0,
    l = 0;
  const counts = { TP: 0, SL: 0, EOD: 0 };
  for (const t of rows) {
    const v = isAudit ? t.audit.net : t.net;
    counts[isAudit ? t.audit.why : t.reason]++;
    if (v > 0) {
      gain += v;
      w++;
    } else if (v < 0) {
      loss -= v;
      l++;
    }
    equity += v;
    peak = Math.max(peak, equity);
    dd = Math.max(dd, peak - equity);
  }
  const n = rows.length,
    net = equity / ticks;
  const result = {
    n,
    w,
    l,
    flat: n - w - l,
    wr: n ? (w * 100) / n : null,
    gross: net + 2 * n,
    cost: 2 * n,
    net,
    pf: loss ? gain / loss : gain ? "∞" : null,
    dd: dd / ticks,
    avgWin: w ? gain / ticks / w : null,
    avgLoss: l ? loss / ticks / l : null,
    exp: n ? net / n : null,
    ...counts,
  };
  result.gates = [
    loss ? 4 * gain >= 5 * loss : gain > 0,
    equity > 2 * ticks * n,
    dd < 180 * ticks,
    n >= 25,
  ];
  return result;
}

function verify(bars, start, full) {
  const feed = new Proxy(
    {
      *[Symbol.iterator]() {
        for (const b of bars) yield b;
      },
    },
    {
      get(obj, key) {
        assert.equal(key, Symbol.iterator);
        return obj[key];
      },
    },
  );
  assert.deepEqual(replay(feed, start), full);
  let n = 0;
  const times = full.events.map((e) =>
    e.bar !== undefined
      ? e.bar + step
      : e.entry !== undefined && e.trigger !== undefined
        ? e.signal + step
        : e.signal,
  );
  assert.deepEqual(
    times,
    [...times].sort((a, b) => a - b),
  );
  let count = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (b.d < start) continue;
    while (count < times.length && times[count] <= b.t + step) count++;
    const short = replay(bars.slice(0, i + 1), start);
    assert.deepEqual(
      short.events,
      full.events.slice(0, count),
      "Prefix mismatch " + dateTime(b.t),
    );
    n++;
  }
  assert.equal(n, 8925);
  return n;
}

function stage(half) {
  const data = load(half);
  const full = replay(data.bars, data.start);
  const prefixes = verify(data.bars, data.start, full);
  const keys = new Set();
  for (const t of full.trades) {
    const key = t.d + "-" + t.id;
    assert(!keys.has(key));
    keys.add(key);
    assert(t.risk > 0 && t.risk <= 1000 && t.risk <= 1.5 * t.atr + 1e-9);
    assert(
      t.signal >= startOf(t.d) + 3 * step &&
        t.signal <= startOf(t.d) + 54 * step,
    );
    assert(t.bar >= t.signal && t.bar + step <= startOf(t.d) + 6 * 3600);
    assert(t.gross - cost === t.net);
    t.audit = audit(t, data.minutes);
    assert(t.audit.fill <= startOf(t.d) + 54 * step);
    if (!t.conflict && !t.entryBarStop)
      assert.equal(t.net, t.audit.net, JSON.stringify(t));
  }
  const ids = plans.map((p) => p.id);
  const results = ids.map((id) => {
    const rows = full.trades.filter((t) => t.id === id);
    return { id, base: stats(rows), audit: stats(rows, true) };
  });
  const entryKey = (t) => [t.d, t.signal, t.s, t.entry, t.stop];
  assert.deepEqual(
    full.trades.filter((t) => t.id === "S1").map(entryKey),
    full.trades.filter((t) => t.id === "S1-2R").map(entryKey),
  );
  console.table(
    results.map(({ id, base, audit }) => ({
      id,
      ...base,
      gates: base.gates.map(Number).join(""),
      audit: audit.net,
    })),
  );
  return {
    half,
    revision,
    plans,
    results,
    dates: data.dates,
    warm: data.warm,
    files: data.files,
    specials: data.seenSpecial,
    excluded: data.excluded,
    prefixes,
    trades: full.trades,
  };
}

const folder = ".tools/nifty-5m/";
function main(half) {
  assert(["H1", "H2"].includes(half), "Choose h1 or h2");
  mkdirSync(folder, { recursive: true });
  const hash = digest(readFileSync(fileURLToPath(import.meta.url)));
  const manifest = folder + "freeze.json";
  const path = folder + "H1.json";
  if (half === "H2") {
    const lock = JSON.parse(raw(manifest));
    assert.equal(hash, lock.engine, "Frozen harness changed");
    assert.equal(digest(readFileSync(path)), lock.h1, "H1 results changed");
  }
  const result = stage(half);
  const bytes = JSON.stringify({ ...result, hash }, null, 2);
  writeFileSync(folder + half + ".json", bytes);
  if (half === "H1")
    writeFileSync(
      manifest,
      JSON.stringify({ engine: hash, h1: digest(bytes), revision }, null, 2),
    );
  console.log(half, hash, result.prefixes, "prefix matches");
}

export {
  stats,
  plans,
  load,
  replay,
  audit,
  entry,
  sweep,
  finish,
  openTrade,
  dateTime,
  halfDates,
};
if (process.argv[1] === fileURLToPath(import.meta.url))
  main(process.argv[2]?.toUpperCase());