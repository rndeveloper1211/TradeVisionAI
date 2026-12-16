import { expect, it } from "vitest";
import { AlgoSession, algoModes, type AlgoMode } from "../src/shared/algo";
import { initialPremium, type PremiumBar } from "../src/shared/premium";
const day = "2025-01-02";
const start = Date.parse(day + "T09:15:00+05:30") / 1000;
const at = (minute: number) => start + minute * 60;
const opts = { ...initialPremium, lotSize: 75, split: true };
function fixture(mode: AlgoMode, live = false, bear = false) {
  const s = new AlgoSession(mode, opts, day, live);
  const rows: PremiumBar[] = [];
  for (let j = 0; j < 15; j++) {
    const time = at(j);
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
      strike: 24000,
      expiry: day,
      open: j < 6 ? 98 : 100,
      high: j < 5 ? 99 : j === 5 ? 100 : j === 7 ? 106 : j === 8 ? 110 : 102,
      low: j < 6 ? 97 : 99,
      close: j === 5 ? 100 : j < 5 ? 98 : 101,
    });
  }
  s.ingest(rows);
  return s;
}
it("manual mode requires a click, marks net P&L with costs and exits only once", () => {
  const s = fixture(algoModes[0]);
  s.advance(at(6));
  expect(s.view.phase).toBe("Scanning");
  const c = s.view.choices[0]!;
  s.buy(c, at(6));
  expect(() => s.buy(c, at(6))).toThrow();
  s.advance(at(7));
  expect(s.view.trade).toMatchObject({
    entry: 100.1,
    mark: 101,
    openNet: 60,
    remainingLots: 2,
  });
  expect(() => s.stop()).toThrow();
  s.exit(at(7));
  s.advance(at(10));
  expect(s.view.trade).toMatchObject({
    net: 60,
    status: "Manual exit",
    exit: 100.9,
  });
  expect(() => s.exit(at(10))).toThrow();
});
it("semi-auto requires a current, explicit confirmation and honors a skip", () => {
  const s = fixture(algoModes[1]);
  s.advance(at(6));
  expect(s.view.phase).toBe("Confirm entry");
  s.decide(false, at(6));
  s.advance(at(6));
  expect(s.view.phase).toBe("Scanning");
  expect(() => s.decide(true, at(6))).toThrow();
  s.advance(at(9));
  expect(s.view.trade).toBeUndefined();
  const confirmed = fixture(algoModes[1]);
  confirmed.advance(at(6));
  confirmed.decide(true, at(6));
  confirmed.advance(at(9));
  expect(confirmed.view.trade?.net).toBe(825);
});
it.each([false, true])(
  "auto waits for closed bars before entry and partial/complete fills, PE=%s",
  (bear) => {
    const s = fixture(algoModes[2], false, bear);
    s.advance(at(5));
    expect(s.view.phase).toBe("Scanning");
    s.advance(at(6));
    expect(s.view.phase).toBe("Queued");
    expect(s.view.signal?.side).toBe(bear ? "PE" : "CE");
    s.advance(at(6));
    expect(s.view.trade?.entry).toBeUndefined();
    s.advance(at(7));
    expect(s.view.trade?.firstHit).toBeUndefined();
    s.advance(at(8));
    expect(s.view.trade).toMatchObject({
      firstHit: true,
      remainingLots: 1,
      openNet: 367.5,
    });
    s.advance(at(9));
    expect(s.view.trade).toMatchObject({ status: "T2", net: 825 });
    s.advance(at(14));
    expect(s.view.trade?.exitTime).toBe(at(9));
  },
);
it("does not backdate live signals, replay an expired confirmation or mark stale exits", () => {
  const s = fixture(algoModes[1], true);
  s.advance(at(6), at(6) + 15);
  expect(() => s.decide(true, at(7))).toThrow();
  s.decide(true, at(6) + 30);
  expect(s.view.at).toBe(at(7));
  s.advance(at(7), at(7) + 2);
  expect(s.view.trade?.entry).toBeUndefined();
  s.advance(at(8), at(8) + 2);
  expect(s.view.trade?.entryTime).toBe(at(7));
  expect(() => s.exit(at(9))).toThrow();
  s.abandon();
  expect(s.view.phase).toBe("Stopped");
  expect(s.view.trade?.net).toBeUndefined();
});
it("halt cancels a queued entry and missing prices never fill it", () => {
  const cancelled = fixture(algoModes[2]);
  cancelled.advance(at(6));
  cancelled.stop();
  cancelled.advance(at(9));
  expect(cancelled.view.phase).toBe("Stopped");
  const s = new AlgoSession(algoModes[0], opts, day);
  s.ingest([
    {
      time: start,
      side: "PE",
      strike: 24000,
      expiry: day,
      open: 100,
      high: 101,
      low: 99,
      close: 100,
    },
  ]);
  s.advance(at(1));
  s.buy(s.view.choices[0]!, at(1));
  s.advance(at(2));
  expect(s.view.phase).toBe("Data unavailable");
  expect(s.view.trade?.net).toBeUndefined();
});
