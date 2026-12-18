import { it, expect, vi } from "vitest";
import {
  chooseDailyTrade,
  continuousSession,
  evidence,
  type Candidate,
  type DailyTrade,
} from "../src/shared/daily-trade";
import { IndexScanner } from "../src/main/indices/scanner";
import { defaults } from "../src/shared/indices";
import { clean } from "../src/main/indices/analysis";
import { chartSetups, candidates } from "../src/main/browser/strategy-adapter";
import { evaluate, modules } from "../src/shared/research/engine";
import { defaults as settings } from "../src/shared/research/config";
import type { Request } from "../src/shared/research/request";
import { drawings } from "../src/main/browser/research";
import { underlying } from "../src/main/indices/chain";
import { mapping } from "../src/main/indices/feed";
it("rejects master collisions and keeps stream IDs separate", () => {
  const master = "NSE,Nifty Midcap Sel,123\nNSE,Nifty Financial,456";
  expect(underlying(master, "FINNIFTY")).toBe("456");
  expect(underlying(master, "MIDCPNIFTY")).toBe("123");
  expect(() =>
    underlying(master + "\nNSE,NIFTY IT,123", "MIDCPNIFTY"),
  ).toThrow();
  const config = structuredClone(defaults);
  config.byIndex.FINNIFTY.rest = "456";
  expect(mapping(config, "FINNIFTY", "stream")).toBeUndefined();
  config.byIndex.FINNIFTY.stream = config.byIndex.MIDCPNIFTY.stream = "5";
  expect(mapping(config, "FINNIFTY", "stream")).toBeUndefined();
  expect(mapping(config, "FINNIFTY", "rest")).toBe("NIDX_456");
});
const open = Date.UTC(2026, 11, 15, 3, 45) / 1000,
  time = open + 3600;
const candidate: Candidate = {
  index: "NIFTY 50",
  strategy: "Big Bar",
  source: "Hybrid",
  version: "1",
  validation: "Verified",
  time,
  minutes: 5,
  direction: "Long",
  entry: 100,
  stop: 98,
  target: 104,
  trend: true,
  ema: true,
  volume: false,
  clean: true,
};
it("does not score reported spot volume even when it spikes; verified option liquidity remains distinct", () => {
  const rows = Array.from({ length: 18 }, (_, i) => ({
    time: open + i * 300,
    open: 100 + i,
    high: 102 + i,
    low: 99 + i,
    close: 101 + i,
    volume: i === 17 ? 1000 : 10,
  }));
  const result = evidence(rows, 5, 15, 1, 2);
  expect(result).toMatchObject({
    trend: true,
    ema: true,
    clean: true,
    volume: false,
  });
  const close = open + rows.length * 300;
  const indexCandidate = { ...candidate, ...result, time: close };
  const selected = chooseDailyTrade(undefined, [indexCandidate], close);
  expect(selected?.score).toBe(85);
  expect(selected?.evidence).not.toContain("Volume +15");
  const confirmed = chooseDailyTrade(
    undefined,
    [{ ...indexCandidate, option: true }],
    close,
  );
  expect(confirmed?.score).toBe(100);
  expect(confirmed?.evidence).toContain("ATM liquidity +15");
  const shortTape = rows.slice(0, 12).map((b, i) => ({
    ...b,
    volume: i === 11 ? 1000 : 10,
  }));
  const early = {
    ...candidate,
    strategy: "Range breakout",
    time: open + shortTape.length * 300,
    ...evidence(shortTape, 5, 15, 1, 2),
  };
  expect(chooseDailyTrade(undefined, [early], early.time)).toBeUndefined();
  expect(
    chooseDailyTrade(undefined, [{ ...early, option: true }], early.time)
      ?.score,
  ).toBe(75);
});
it("scores simultaneous confirmations once and rejects weak, stale and conflicting references", () => {
  const second = { ...candidate, strategy: "15m ORB", option: true };
  expect(
    chooseDailyTrade(undefined, [candidate, second, second], time),
  ).toMatchObject({ score: 100, confirmations: ["15m ORB", "Big Bar"] });
  expect(
    chooseDailyTrade(undefined, [{ ...candidate, trend: false }], time),
  ).toBeUndefined();
  expect(chooseDailyTrade(undefined, [candidate], time + 90)).toBeUndefined();
  expect(
    chooseDailyTrade(
      undefined,
      [candidate, { ...second, direction: "Short", stop: 102, target: 96 }],
      time,
    ),
  ).toBeUndefined();
});
it("keeps one paper alert across a higher score, restart and IST rollover, storing only allowed fields", () => {
  const config = structuredClone(defaults);
  config.byIndex["NIFTY 50"].alerts = true;
  const saved = new Map<number, DailyTrade>(),
    notify = vi.fn();
  const make = () =>
    new IndexScanner(config, notify, async () => {}, undefined, undefined, {
      load: (d) => saved.get(d),
      save: (d, t) => {
        saved.set(d, t);
      },
    });
  const scanner = make(),
    extra = { ...candidate, token: "sensitive-test-value" };
  scanner.selectPaper([extra], time);
  scanner.selectPaper([{ ...candidate, volume: true }], time + 1);
  const restarted = make();
  restarted.selectPaper([candidate], time + 2);
  expect(notify).toHaveBeenCalledTimes(1);
  expect(JSON.stringify([...saved.values()])).not.toContain(extra.token);
  restarted.selectPaper([{ ...candidate, time: time + 86400 }], time + 86400);
  expect(notify).toHaveBeenCalledTimes(2);
});
it("sorts, drops unfinished candles, coalesces exact duplicates and rejects conflicting minutes", () => {
  const a = { time: open, open: 10, high: 11, low: 9, close: 10 },
    b = { ...a, time: open + 60 };
  expect(clean([b, a, a, { ...b, time: open + 120 }], open + 120)).toEqual([
    a,
    b,
  ]);
  expect(
    continuousSession(
      clean([a, b, { ...b, high: 12 }], open + 120),
      open + 120,
    ),
  ).toBe(false);
});
const req: Request = {
  type: "research",
  mode: "Hybrid",
  indices: ["NIFTY 50"],
  follow: true,
  selected: [modules[4]!.name],
  settings,
  draw: true,
  layers: ["bigbar", "sweep", "orb", "scalp", "levels", "fvg"],
};
function run(values: number[][]) {
  const tape = values.map(([o, h, l, c], i) => ({
    time: open + i * 300,
    open: o!,
    high: h!,
    low: l!,
    close: c!,
  }));
  const result = evaluate(
    tape,
    open + tape.length * 300,
    settings,
    req.selected,
    5,
  );
  chartSetups(result, req);
  return result;
}
it("draws ORB, FVG and morning confirmation from the same closed tape", () => {
  const result = run([
    [100, 101, 99, 100],
    [100, 107, 100, 106],
    [106, 109, 104, 108],
    [108, 109, 102, 105],
    [105, 111, 104.5, 110],
  ]);
  expect(candidates(result, "NIFTY 50", req).map((s) => s.strategy)).toEqual(
    expect.arrayContaining(["15m ORB", "FVG", "Morning Scalp"]),
  );
  expect(drawings(result, req).map((m) => m.shape)).toEqual(
    expect.arrayContaining(["arrow_up", "rectangle", "trend_line"]),
  );
});
it.each([
  ["Big Bar", [100, 105, 100, 105]],
  ["Liquidity Sweep", [100, 101, 96, 100]],
] as const)("adapts %s with a later confirmation", (strategy, setup) => {
  const result = run([
    ...Array(10).fill([100, 101, 99, 100]),
    [...setup],
    [105, 107, 104, 106],
  ]);
  expect(candidates(result, "NIFTY 50", req)).toContainEqual(
    expect.objectContaining({ strategy, time }),
  );
});
