import { describe, expect, it } from "vitest";
import {
  advanceDailyRisk,
  createDailyRiskState,
  dailyExposure,
  istSessionDay,
  reservePaperEntry,
  setRiskHalt,
  updateRiskPosition,
  defaultTradeConfig,
  openPaperTrade,
  tradeExposure,
  advancePaperTrade,
  type DailyRiskState,
  type DailyLimits,
  type EntryRequest,
  type ExposureUpdate,
} from "../../src/shared/risk";
import { at, candle, contractId } from "./fixtures";
const limits: DailyLimits = {
  riskBps: 100,
  dailyLossLimitPaise: 30_000,
  maxTrades: 5,
  maxConsecutiveLosses: 3,
  maxQuoteAgeSec: 10,
  cooldownSec: 60,
};
const request: EntryRequest = {
  tradeId: "a",
  contractId,
  nowSec: at,
  quoteSec: at,
  capitalPaise: 2_000_000,
  cashBeforeReservationsPaise: 1_000_000,
  entryPaise: 10000,
  stopPaise: 9500,
  slipPerUnitPerFillPaise: 10,
  roundTripFeesPaise: 100,
  unitsPerLot: 10,
  maxLots: 2,
};
const start = () => createDailyRiskState(at);
function reserved(
  state = start(),
  patch: Partial<EntryRequest> = {},
  l = limits,
): DailyRiskState {
  const r = reservePaperEntry(state, { ...request, ...patch }, l);
  if (!r.allowed) throw new Error(r.reason);
  return r.state;
}
const close = (net: number): ExposureUpdate => ({
  remainingLots: 0,
  realizedNetPaise: net,
  unrealizedNetPaise: 0,
  reservedRiskPaise: 0,
  reservedCashPaise: 0,
});
const update = (
  state: DailyRiskState,
  tradeId: string,
  revision: number,
  u: ExposureUpdate,
  nowSec = at,
  l = limits,
) => updateRiskPosition(state, tradeId, revision, u, nowSec, l);

describe("daily state and Phase 1 re-use", () => {
  it("atomically reserves sized lots, risk and cash without mutating previous state", () => {
    const state = start();
    const r = reservePaperEntry(state, request, limits);
    expect(r).toMatchObject({
      allowed: true,
      lots: 2,
      modeledRiskPaise: 10500,
    });
    if (!r.allowed) throw new Error("entry denied");
    expect(r.state.tradesToday).toBe(1);
    expect(dailyExposure(r.state)).toEqual({
      realizedNetPaise: 0,
      unrealizedNetPaise: 0,
      reservedRiskPaise: 10500,
      reservedCashPaise: 200300,
      openPositions: 1,
    });
    expect(state.positions).toHaveLength(0);
    expect(reservePaperEntry(r.state, request, limits)).toMatchObject({
      allowed: false,
      reason: "DUPLICATE_TRADE",
    });
  });
  it("reserves risk and cash before sizing another entry", () => {
    const first = reserved();
    const r = reservePaperEntry(
      first,
      { ...request, tradeId: "b", cashBeforeReservationsPaise: 300500 },
      limits,
    );
    expect(r).toMatchObject({ allowed: true, lots: 1 });
    expect(
      reservePaperEntry(
        first,
        { ...request, tradeId: "b", cashBeforeReservationsPaise: 200300 },
        limits,
      ),
    ).toMatchObject({ allowed: false, reason: "CASH" });
    expect(
      reservePaperEntry(
        first,
        { ...request, tradeId: "b" },
        { ...limits, dailyLossLimitPaise: 15000 },
      ),
    ).toMatchObject({ allowed: false, reason: "RISK_BUDGET" });
  });
  it("rejects stale, future and malformed premium inputs through Phase 1", () => {
    expect(
      reservePaperEntry(start(), { ...request, quoteSec: at - 11 }, limits),
    ).toMatchObject({ allowed: false, reason: "STALE_QUOTE" });
    expect(
      reservePaperEntry(start(), { ...request, quoteSec: at + 1 }, limits),
    ).toMatchObject({ allowed: false, reason: "STALE_QUOTE" });
    expect(
      reservePaperEntry(
        start(),
        { ...request, stopPaise: request.entryPaise },
        limits,
      ),
    ).toMatchObject({ allowed: false, reason: "INVALID_INPUT" });
  });
  it("updates cumulative realized and unrealized amounts and releases partial exposure", () => {
    const s = reserved();
    const partial: ExposureUpdate = {
      remainingLots: 1,
      realizedNetPaise: 6700,
      unrealizedNetPaise: 500,
      reservedRiskPaise: 5200,
      reservedCashPaise: 100100,
    };
    const p = update(s, "a", 1, partial);
    expect(dailyExposure(p)).toEqual({
      realizedNetPaise: 6700,
      unrealizedNetPaise: 500,
      reservedRiskPaise: 5200,
      reservedCashPaise: 100100,
      openPositions: 1,
    });
    const marked = update(p, "a", 2, { ...partial, unrealizedNetPaise: -250 });
    expect(marked.realizedNetPaise).toBe(6700);
    const end = update(marked, "a", 3, close(21500));
    expect(dailyExposure(end)).toEqual({
      realizedNetPaise: 21500,
      unrealizedNetPaise: 0,
      reservedRiskPaise: 0,
      reservedCashPaise: 0,
      openPositions: 0,
    });
    expect(reservePaperEntry(end, request, limits)).toMatchObject({
      allowed: false,
      reason: "DUPLICATE_TRADE",
    });
  });
  it("connects actual trade state exposure to daily ledger including one-time fees", () => {
    let ledger = reserved();
    let trade = openPaperTrade({
      tradeId: "a",
      contractId,
      entrySec: at,
      durationSec: 60,
      entryPaise: 10000,
      config: {
        ...defaultTradeConfig(10),
        slipPerUnitPerFillPaise: 10,
        roundTripFeesPaise: 100,
      },
    });
    ledger = update(ledger, "a", 1, tradeExposure(trade));
    expect(ledger.realizedNetPaise).toBe(-100);
    trade = advancePaperTrade(
      trade,
      candle(0, 10000, 10800, 9600, 10700),
      at + 60,
    );
    ledger = update(ledger, "a", 2, tradeExposure(trade), at + 60);
    trade = advancePaperTrade(
      trade,
      candle(1, 10700, 11500, 10600, 11500),
      at + 120,
    );
    ledger = update(ledger, "a", 3, tradeExposure(trade), at + 120);
    expect(ledger.realizedNetPaise).toBe(21500);
    expect(ledger.positions).toHaveLength(0);
  });
  it("rejects duplicate and out-of-order revisions and risk/cash or lot increases", () => {
    const s = reserved();
    const partial = {
      remainingLots: 1,
      realizedNetPaise: 0,
      unrealizedNetPaise: 0,
      reservedRiskPaise: 5000,
      reservedCashPaise: 100000,
    };
    expect(() => update(s, "missing", 1, partial)).toThrow(RangeError);
    expect(() => update(s, "a", 2, partial)).toThrow(RangeError);
    const p = update(s, "a", 1, partial);
    expect(() => update(p, "a", 1, partial)).toThrow(RangeError);
    for (const invalid of [
      { remainingLots: 2 },
      { reservedRiskPaise: 5001 },
      { reservedCashPaise: 100001 },
      { remainingLots: 0 },
      { unrealizedNetPaise: 0.1 },
    ]) {
      expect(() => update(p, "a", 2, { ...partial, ...invalid })).toThrow(
        RangeError,
      );
    }
  });
  it("rejects new entries at realized and unrealized daily loss caps", () => {
    const s = reserved();
    const loss = update(s, "a", 1, close(-30000));
    expect(
      reservePaperEntry(
        loss,
        { ...request, tradeId: "b", nowSec: at + 60, quoteSec: at + 60 },
        limits,
      ),
    ).toMatchObject({ allowed: false, reason: "DAILY_LOSS" });
    const mark = update(s, "a", 1, {
      remainingLots: 2,
      realizedNetPaise: 0,
      unrealizedNetPaise: -30000,
      reservedRiskPaise: 10500,
      reservedCashPaise: 200300,
    });
    expect(
      reservePaperEntry(mark, { ...request, tradeId: "b" }, limits),
    ).toMatchObject({ allowed: false, reason: "DAILY_LOSS" });
  });
  it("enforces trade cap and cooldown at exact boundary; only full losing trades count", () => {
    const s = reserved();
    expect(
      reservePaperEntry(
        s,
        { ...request, tradeId: "b" },
        { ...limits, maxTrades: 1 },
      ),
    ).toMatchObject({ allowed: false, reason: "TRADE_LIMIT" });
    const partial = update(s, "a", 1, {
      remainingLots: 1,
      realizedNetPaise: -100,
      unrealizedNetPaise: 0,
      reservedRiskPaise: 5000,
      reservedCashPaise: 100000,
    });
    expect(partial.consecutiveLosses).toBe(0);
    const end = update(partial, "a", 2, close(-500));
    expect(end.consecutiveLosses).toBe(1);
    expect(
      reservePaperEntry(
        end,
        { ...request, tradeId: "b", nowSec: at + 59, quoteSec: at + 59 },
        limits,
      ),
    ).toMatchObject({ allowed: false, reason: "COOLDOWN" });
    const next = reserved(end, {
      tradeId: "b",
      nowSec: at + 60,
      quoteSec: at + 60,
    });
    const end2 = update(next, "b", 1, close(-500), at + 60);
    const next2 = reserved(end2, {
      tradeId: "c",
      nowSec: at + 120,
      quoteSec: at + 120,
    });
    const end3 = update(next2, "c", 1, close(-500), at + 120);
    expect(end3.consecutiveLosses).toBe(3);
    expect(
      reservePaperEntry(
        end3,
        { ...request, tradeId: "d", nowSec: at + 180, quoteSec: at + 180 },
        limits,
      ),
    ).toMatchObject({ allowed: false, reason: "LOSS_STREAK" });
    expect(update(next, "b", 1, close(0), at + 60).consecutiveLosses).toBe(0);
  });
  it("kill switch rejects entries but never blocks closure, even outside session", () => {
    const s = setRiskHalt(reserved(), true, at);
    expect(
      reservePaperEntry(s, { ...request, tradeId: "b" }, limits),
    ).toMatchObject({ allowed: false, reason: "HALTED" });
    const outside = at + 7 * 3600;
    const end = update(s, "a", 1, close(-500), outside);
    expect(end.positions).toHaveLength(0);
    expect(end.halted).toBe(true);
    expect(setRiskHalt(end, false, outside).halted).toBe(false);
  });
  it("resets at IST midnight while preserving halt, unresolved trades and IDs", () => {
    const s = setRiskHalt(reserved(), true, at);
    const midnight = Date.parse("2025-01-03T00:00:00+05:30") / 1000;
    expect(istSessionDay(midnight - 1)).toBe("2025-01-02");
    expect(istSessionDay(midnight)).toBe("2025-01-03");
    const next = advanceDailyRisk(s, midnight);
    expect(next).toMatchObject({
      sessionDay: "2025-01-03",
      tradesToday: 0,
      realizedNetPaise: 0,
      consecutiveLosses: 0,
      halted: true,
      seenTradeIds: ["a"],
    });
    expect(next.positions).toHaveLength(1);
    const tomorrow = at + 86400;
    const allowedHalt = setRiskHalt(next, false, tomorrow);
    expect(
      reservePaperEntry(
        allowedHalt,
        { ...request, tradeId: "b", nowSec: tomorrow, quoteSec: tomorrow },
        limits,
      ),
    ).toMatchObject({ allowed: false, reason: "UNRECONCILED_POSITION" });
    const closed = update(allowedHalt, "a", 1, close(-500), tomorrow);
    expect(closed.realizedNetPaise).toBe(-500);
    expect(closed.tradesToday).toBe(0);
    expect(() => advanceDailyRisk(closed, at)).toThrow(RangeError);
  });
  it("supports configurable regular session boundaries, rejects weekend entries", () => {
    const morning = Date.parse("2025-01-02T09:15:00+05:30") / 1000;
    const closeTime = Date.parse("2025-01-02T15:30:00+05:30") / 1000;
    const check = (nowSec: number, l = limits) =>
      reservePaperEntry(
        createDailyRiskState(nowSec),
        { ...request, nowSec, quoteSec: nowSec },
        l,
      );
    expect(check(morning - 1)).toMatchObject({
      allowed: false,
      reason: "OUTSIDE_SESSION",
    });
    expect(check(morning)).toMatchObject({ allowed: true });
    expect(check(closeTime - 1)).toMatchObject({ allowed: true });
    expect(check(closeTime)).toMatchObject({
      allowed: false,
      reason: "OUTSIDE_SESSION",
    });
    expect(check(morning + 2 * 86400)).toMatchObject({
      allowed: false,
      reason: "OUTSIDE_SESSION",
    });
    expect(
      check(morning, { ...limits, sessionOpenSec: 9 * 3600 + 16 * 60 }),
    ).toMatchObject({ allowed: false, reason: "OUTSIDE_SESSION" });
    expect(() => check(morning, { ...limits, sessionCloseSec: 1 })).toThrow(
      RangeError,
    );
  });
});

it("retains position identity when a malformed update carries unexpected properties", () => {
  const s = reserved();
  const patch = {
    remainingLots: 1,
    realizedNetPaise: 10,
    unrealizedNetPaise: 0,
    reservedRiskPaise: 5000,
    reservedCashPaise: 100000,
    tradeId: "wrong",
    contractId: "wrong",
    openedDay: "wrong",
    revision: 999,
  };
  expect(update(s, "a", 1, patch).positions[0]).toMatchObject({
    tradeId: "a",
    contractId,
    openedDay: s.sessionDay,
    revision: 1,
  });
  expect(() => update(s, "a", 1, { ...patch, reservedCashPaise: 0 })).toThrow(
    RangeError,
  );
});
