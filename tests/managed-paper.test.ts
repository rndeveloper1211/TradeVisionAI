import { expect, it } from "vitest";
import { AlgoSession, algoModes } from "../src/shared/algo";
import {
  ManagedPaper,
  riskDefaults,
  type RiskSettings,
} from "../src/shared/managed-paper";
import { initialPremium, type PremiumBar } from "../src/shared/premium";
import { createDailyRiskState } from "../src/shared/risk";
const day = "2025-01-02";
const at = (i: number) => Date.parse(day + "T09:15:00+05:30") / 1000 + i * 60;
const opts = {
  ...initialPremium,
  lotSize: 75,
  stop: 5,
  t1: 7,
  t2: 15,
  split: true,
};
function fixture(
  overrides: Partial<RiskSettings> = {},
  live = false,
  low = 99,
  high = 102,
  close = 101,
) {
  const risk = new ManagedPaper(
    { ...riskDefaults, ...overrides },
    createDailyRiskState(at(0)),
  );
  const s = new AlgoSession(algoModes[0], opts, day, live, risk);
  const bars: PremiumBar[] = Array.from({ length: 15 }, (_, i) => ({
    time: at(i),
    side: "CE",
    strike: 24000,
    expiry: day,
    open: 100,
    high: i === 1 ? high : 102,
    low: i === 1 ? low : 99,
    close: i === 1 ? close : 101,
  }));
  s.ingest(bars);
  s.advance(at(1));
  s.buy(s.view.choices[0]!, at(1));
  return { s, risk };
}
it("uses the slipped buy price for both risk and premium levels", () => {
  const { s, risk } = fixture({}, false, 95.05);
  expect(risk.ledger.tradesToday).toBe(0);
  s.advance(at(2));
  expect(s.view.trade).toMatchObject({
    entry: 100.1,
    stop: 95.1,
    t1: 107.1,
    t2: 115.1,
    exit: 95,
    net: -825,
  });
  expect(risk.ledger).toMatchObject({
    realizedNetPaise: -82500,
    positions: [],
    tradesToday: 1,
    consecutiveLosses: 1,
    cooldownUntilSec: at(7),
  });
});
it("sizes down and releases cash on a manual replay exit", () => {
  const { s, risk } = fixture({ percent: 0.5 });
  s.advance(at(2));
  s.advance(at(2));
  expect(s.view.trade).toMatchObject({
    approvedLots: 1,
    remainingLots: 1,
    openNet: 0,
  });
  expect(() => new ManagedPaper(riskDefaults, risk.ledger)).toThrow(
    /Unresolved/,
  );
  s.exit(at(2));
  expect(s.view.trade?.net).toBe(0);
  expect(risk.ledger.positions).toHaveLength(0);
});
it("rejects insufficient budget, stale quotes and incomplete ATR history", () => {
  for (const { s, risk } of [
    fixture({ percent: 0.1 }),
    fixture({}, true),
    fixture({ stop: "ATR" }),
  ]) {
    s.advance(s.live ? at(3) : at(2), s.live ? at(3) + 31 : at(2));
    expect(s.view.phase).toBe("Stopped");
    expect(risk.ledger.tradesToday).toBe(0);
    expect(s.view.trade).toBeUndefined();
  }
});
it("takes a partial and applies the fixed trail only on a later candle", () => {
  const { s, risk } = fixture({ trail: "FIXED" }, false, 99, 109, 108);
  s.advance(at(2));
  expect(s.view.trade).toMatchObject({
    stop: 106,
    remainingLots: 1,
    firstHit: true,
  });
  s.advance(at(3));
  expect(s.view.trade).toMatchObject({
    exit: 99.9,
    exitAtOpen: true,
    status: "Stop",
  });
  expect(risk.ledger.realizedNetPaise).toBe(100 * s.view.trade!.net!);
});
it("waits for the queued live exit open and a completed bar", () => {
  const { s, risk } = fixture({}, true);
  s.advance(at(3), at(3) + 2);
  s.exit(at(3) + 3);
  s.advance(at(4), at(4) + 2);
  expect(s.view.phase).toBe("Open");
  s.advance(at(5), at(5) + 2);
  expect(s.view.trade).toMatchObject({
    exitTime: at(4),
    exit: 99.9,
    status: "Manual exit",
    net: -90,
  });
  expect(risk.ledger.positions).toHaveLength(0);
});
it("closes at the session cutoff only once", () => {
  const { s, risk } = fixture();
  s.advance(at(15));
  s.advance(at(16));
  expect(s.view.trade).toMatchObject({ status: "Time exit", exitTime: at(15) });
  expect(risk.ledger.tradesToday).toBe(1);
});
