import { test } from "vitest";
import assert from "node:assert/strict";
import {
  entry,
  openTrade,
  finish,
  sweep,
  audit,
  stats,
  plans,
} from "./nifty-15m-strategy-screen.mjs";

test("ORB uses the closer stop and the EMA gate in either direction", () => {
  const or = { h: 110, l: 90 };
  assert.equal(entry("S1", { c: 120, l: 93 }, { e20: 115 }, or).stop, 100);
  assert.equal(entry("S1", { c: 80, h: 88 }, { e20: 95 }, or).stop, 88);
  assert.equal(entry("S1", { c: 80, h: 88 }, { e20: 79 }, or), undefined);
});
test("sweeps require 40 percent wick and skip two-sided sweeps", () => {
  const pd = { h: 109, l: 89 },
    or = { h: 108, l: 90 };
  assert.deepEqual(sweep({ o: 106, h: 110, l: 100, c: 104 }, or, pd), {
    s: -1,
    key: "PDH",
    trigger: 99,
    stop: 111,
  });
  assert.equal(sweep({ o: 107, h: 110, l: 100, c: 104 }, or, pd), undefined);
  assert.equal(sweep({ o: 100, h: 120, l: 80, c: 101 }, or, pd), undefined);
});
test("pullback requires prior directional impulse and a zone touch", () => {
  const args = [
    { e9: 110, e21: 102 },
    { o: 100 },
    { o: 110, c: 121, fast: 113 },
    { h: 120 },
  ];
  const b = { o: 111, c: 114, l: 110, h: 115 };
  assert.equal(entry("S3", b, ...args).stop, 109);
  assert.equal(entry("S3", { ...b, l: 111 }, ...args), undefined);
  assert.equal(entry("S3", b, ...args.slice(0, 3), { h: 121 }), undefined);
});
test("risk boundaries are inclusive and gap stops use the open", () => {
  const args = { s: 1, stop: 1000, atr: 800 };
  const pos = openTrade(plans[0], args, 2000, {});
  assert.equal(pos.target, 3500);
  assert.equal(openTrade(plans[0], args, 2001, {}), undefined);
  assert.equal(openTrade(plans[0], { ...args, atr: 600 }, 1901, {}), undefined);
  assert.equal(finish(pos, { o: 999, h: 4000, l: 900 }, false).exit, 999);
  assert.equal(finish(pos, { o: 1500, h: 4000, l: 900 }, false).conflict, true);
  assert.equal(
    finish(pos, { o: 1500, h: 2200, l: 1200, c: 1700, i: 23 }, false).net,
    -340,
  );
});
test("a stop before the entry minute does not close an unfilled order", () => {
  const d = "2026-01-01",
    signal = Date.parse(d + "T10:00:00+05:30") / 1000;
  const t = {
    d,
    signal,
    entry: 100,
    trigger: 100,
    stop: 90,
    target: 115,
    s: 1,
  };
  const mins = new Map([
    [signal, { o: 92, h: 98, l: 88, c: 95 }],
    [signal + 60, { o: 95, h: 116, l: 94, c: 110 }],
  ]);
  assert.equal(audit(t, mins).why, "TP");
  mins.get(signal + 60).l = 89;
  const r = audit(t, mins);
  assert(r.uncertain);
  assert.equal(r.why, "SL");
});
test("screen tests thresholds before rounding", () => {
  const rows = Array.from({ length: 25 }, (_, i) => ({
    reason: "TP",
    net: i === 0 ? -3600 : 300,
  }));
  assert.deepEqual(stats(rows).gates, [true, true, false, true]);
  assert.equal(stats(rows.slice(1)).gates[3], false);
  assert.equal(stats([{ net: 40, reason: "EOD" }]).gates[1], false);
});
