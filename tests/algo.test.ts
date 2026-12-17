import { expect, it } from "vitest";
import { AlgoSession, algoModes, type AlgoMode } from "../src/shared/algo";
import {
  bigBarEmaSignal,
  initialPremium,
  sessionEma,
  type PremiumBar,
} from "../src/shared/premium";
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
it("previews only closed premiums before a signal and locks to the entry contract", () => {
  const s = fixture(algoModes[0]);
  expect(s.previewContracts()).toEqual([]);
  s.advance(at(3));
  expect(s.previewContracts()).toEqual(["CE/24000"]);
  expect(s.chartBars("CE/24000").map((b) => b.time)).toEqual([
    at(0),
    at(1),
    at(2),
  ]);
  s.buy(s.view.choices[0]!, at(3));
  expect(s.previewContracts()).toEqual([]);
  expect(s.chartBars("PE/24000")).toHaveLength(3);
});
it("uses complete five-minute windows and SMA seeds for both Big Bar lines", () => {
  const s = new AlgoSession(
    algoModes[0],
    { ...opts, strategy: "Big Bar EMA 9/15", opening: false, itm: true },
    day,
  );
  const rows: PremiumBar[] = Array.from({ length: 80 }, (_, i) => ({
    side: "INDEX",
    time: at(i),
    open: 100,
    high: 120,
    low: 99,
    close: 100 + Math.floor(i / 5),
  }));
  s.ingest(rows.slice(1));
  s.advance(at(74));
  expect(s.indexChart()).toBeUndefined();
  s.ingest([rows[0]!]);
  expect(s.indexChart()).toHaveLength(14);
  expect(sessionEma(s.indexChart()!, 15)).toEqual([]);
  s.advance(at(80));
  expect(sessionEma(s.indexChart()!, 9)).toEqual([
    104, 105, 106, 107, 108, 109, 110, 111,
  ]);
  expect(sessionEma(s.indexChart()!, 15)).toEqual([107, 108]);
});
it.each([1, -1])(
  "requires a fresh crossover on the confirmation bar, direction %s",
  (sign) => {
    const makeSpot = (earlyOffset: number) =>
      new Map(
        Array.from({ length: 80 }, (_, i) => {
          const time = at(i);
          const close =
            24000 + sign * (i < 20 ? earlyOffset : i < 70 ? 0 : i < 75 ? 4 : 6);
          const open = i < 70 ? close : 24000 + sign * (i < 75 ? 0 : 4);
          const pad = i < 70 ? 1 : 0;
          return [
            time,
            {
              time,
              open,
              close,
              high: Math.max(open, close) + pad,
              low: Math.min(open, close) - pad,
            },
          ] as const;
        }),
      );
    const config = {
      ...opts,
      strategy: "Big Bar EMA 9/15" as const,
      opening: false,
      itm: true,
    };
    expect(bigBarEmaSignal(makeSpot(4), start, at(79), config)).toBeNull();
    expect(bigBarEmaSignal(makeSpot(4), start, at(80), config)).toEqual({
      side: sign > 0 ? "CE" : "PE",
      strike: 24000 - sign * 50,
    });
    expect(bigBarEmaSignal(makeSpot(0), start, at(80), config)).toBeNull();
  },
);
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
function livePosition() {
  const s = new AlgoSession(
    algoModes[0],
    { ...opts, stop: 5, t1: 7, t2: 15 },
    day,
    true,
  );
  s.ingest([premiumMinute(0), premiumMinute(1), premiumMinute(2)]);
  s.advance(at(1), at(1) + 2);
  s.buy(s.view.choices[0]!, at(1) + 2);
  s.advance(at(3), at(3) + 2);
  return s;
}
function premiumMinute(i: number, price = 100): PremiumBar {
  return {
    time: at(i),
    side: "CE",
    strike: 24000,
    expiry: day,
    open: price,
    high: price + 1,
    low: price - 1,
    close: price,
  };
}
it("queues live exits after the click and waits for a completed fill candle", () => {
  const s = livePosition();
  s.exit(at(3) + 45);
  expect(s.view.exitAt).toBe(at(4));
  expect(() => s.exit(at(3) + 50)).toThrow();
  s.ingest([premiumMinute(3), premiumMinute(4, 102)]);
  s.advance(at(4));
  expect(s.view.trade?.net).toBeUndefined();
  s.advance(at(5));
  expect(s.view.trade).toMatchObject({
    status: "Manual exit",
    exitTime: at(4),
    exitAtOpen: true,
    exit: 101.9,
    net: 210,
  });
});
it("retains realized partial proceeds and entry when earlier candles are revised", () => {
  const s = livePosition();
  s.ingest([premiumMinute(2, 110), { ...premiumMinute(3), high: 108 }]);
  s.advance(at(4));
  expect(s.view.trade).toMatchObject({ entry: 100.1, remainingLots: 1 });
  s.exit(at(4) + 10);
  s.ingest([premiumMinute(3), premiumMinute(4), premiumMinute(5, 102)]);
  s.advance(at(6));
  expect(s.view.trade).toMatchObject({
    entry: 100.1,
    firstHit: true,
    exit: 101.9,
    net: 592.5,
  });
});
it("honors an earlier stop before a queued manual exit", () => {
  const s = livePosition();
  s.exit(at(3) + 15);
  s.ingest([{ ...premiumMinute(3), low: 94 }, premiumMinute(4, 102)]);
  s.advance(at(5));
  expect(s.view.trade).toMatchObject({ status: "Stop", exit: 95, net: -825 });
});
it("does not substitute a later open for a missing manual exit candle", () => {
  const s = livePosition();
  s.exit(at(3) + 45);
  s.ingest([premiumMinute(3), premiumMinute(5, 111)]);
  s.advance(at(6));
  expect(s.view.phase).toBe("Data unavailable");
  expect(s.view.trade?.net).toBeUndefined();
  s.ingest([premiumMinute(4, 102)]);
  s.advance(at(6));
  expect(s.view.trade).toMatchObject({ exitTime: at(4), exit: 101.9 });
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
