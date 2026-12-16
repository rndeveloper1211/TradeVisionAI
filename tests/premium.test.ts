import { it, expect } from "vitest";
import {
  backtest,
  initialPremium,
  parsePremium,
  targets,
  summary,
  csvHeader,
  type PremiumBar,
} from "../src/shared/premium";

const day = Date.parse("2025-01-02T09:15:00+05:30") / 1000;
const o = { ...initialPremium, lotSize: 75, fees: 0, slip: 0 };
function candles(bear = false, strike = 24000) {
  const rows: PremiumBar[] = [];
  for (let j = 0; j < 30; j++) {
    const time = day + j * 60;
    rows.push({
      time,
      side: "INDEX",
      open: 24000,
      high: 24005,
      low: 23995,
      close: bear ? 23999 : 24001,
    });
    rows.push({
      time,
      side: bear ? "PE" : "CE",
      strike,
      expiry: "2025-01-02",
      open: j < 6 ? 98 : 100,
      high: j < 5 ? 99 : j === 5 ? 100 : 101,
      low: 98,
      close: j === 5 ? 100 : j < 5 ? 98 : 100,
    });
  }
  return rows;
}
const replay = (bars: PremiumBar[], opts = o, now = day + 3600) =>
  backtest(bars, opts, now)[0]!;
it.each([false, true])(
  "uses the closed 5m direction and 1m breakout before buying, PE=%s",
  (bear) => {
    const b = candles(bear);
    b[13]!.high = 120;
    expect(replay(b)).toMatchObject({
      side: bear ? "PE" : "CE",
      entry: 100,
      entryTime: day + 360,
      stop: 97,
      t1: 105,
      t2: 107,
      net: 1050,
    });
    expect(replay(b, o, day + 359).entry).toBeUndefined();
    expect(replay(b, o, day + 360).status).toBe("Awaiting candle");
    expect(replay(b, { ...o, split: true }).net).toBe(900);
  },
);
it("matches one-step ITM on the correct side and never substitutes the index", () => {
  for (const bear of [true, false]) {
    const b = candles(bear, bear ? 24050 : 23950);
    expect(replay(b).net).toBeUndefined();
    expect(replay(b, { ...o, itm: true }).side).toBe(bear ? "PE" : "CE");
    expect(replay(b.filter((x) => x.side === "INDEX")).entry).toBeUndefined();
  }
});
it("caps opening trades at 09:30 and regular trades at 15 minutes", () => {
  const b = candles();
  b[31]!.high = 110;
  expect(replay(b)).toMatchObject({ status: "Time exit", exitTime: day + 900 });
  expect(replay(b, { ...o, opening: false }).status).toBe("T2");
  expect(replay(candles(), { ...o, opening: false }).exitTime).toBe(day + 1260);
});
it("applies stops before unordered targets, accounts for gaps and excludes missing exits", () => {
  const b = candles();
  b[13]!.high = 111;
  b[13]!.low = 96;
  expect(replay(b)).toMatchObject({
    ambiguous: true,
    status: "Stop",
    net: -450,
  });
  const gap = candles();
  Object.assign(gap[15]!, { open: 94, low: 93 });
  expect(replay(gap).net).toBe(-900);
  gap.splice(15, 1);
  const incomplete = replay(gap);
  expect(incomplete.net).toBeUndefined();
  expect(summary([incomplete], o).trades).toBe(0);
});
it("calculates separate net goals without raising lots or assuming fills", () => {
  const opts = { ...o, fees: 60, slip: 0.1, goalMode: true };
  expect(targets(opts)).toEqual({ first: 7.2, second: 10.5 });
  const b = candles();
  b[13]!.high = 108;
  expect(replay(b, opts)).toMatchObject({ status: "Goal", net: 1005 });
  expect(replay(b, { ...opts, stretchMode: true }).status).toBe("Time exit");
  expect(replay(b, { ...opts, goalMode: false }).net).toBe(975);
  expect(() => replay(b, { ...opts, lotSize: 0 })).toThrow();
});
it("rejects bad CSV, mixed expiries and duplicate timestamps", () => {
  const csv = csvHeader + "\n" + day + ",CE,24000,2025-01-02,105,101,95,100";
  expect(() => parsePremium(csv, day + 3600)).toThrow();
  const rows = candles();
  expect(() => replay([...rows, rows[0]!])).toThrow(/Duplicate/);
  Object.assign(rows[1]!, { expiry: "2025-01-09" });
  expect(() => replay(rows)).toThrow(/expiry/);
});
