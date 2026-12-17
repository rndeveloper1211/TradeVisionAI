import {
  evaluatePaperRisk,
  type PaperRiskInput,
  type PaperRiskDecision,
} from "../paper-risk";
import {
  add,
  integer,
  nonblank,
  nonnegative,
  positive,
  safe,
  sum,
} from "./money";

type Phase1Reason = Extract<PaperRiskDecision, { allowed: false }>["reason"];
export type DailyRejection =
  | Phase1Reason
  | "OUTSIDE_SESSION"
  | "DUPLICATE_TRADE"
  | "COOLDOWN"
  | "UNRECONCILED_POSITION";

export type DailyLimits = Readonly<{
  riskBps: number;
  dailyLossLimitPaise: number;
  maxTrades: number;
  maxConsecutiveLosses: number;
  maxQuoteAgeSec: number;
  cooldownSec: number;
  /** Optional regular-session window in IST seconds after midnight. */
  sessionOpenSec?: number;
  sessionCloseSec?: number;
}>;
export type RiskPosition = Readonly<{
  tradeId: string;
  contractId: string;
  openedDay: string;
  revision: number;
  remainingLots: number;
  realizedNetPaise: number;
  unrealizedNetPaise: number;
  reservedRiskPaise: number;
  reservedCashPaise: number;
}>;
export type DailyRiskState = Readonly<{
  sessionDay: string;
  nowSec: number;
  halted: boolean;
  realizedNetPaise: number;
  tradesToday: number;
  consecutiveLosses: number;
  cooldownUntilSec: number;
  positions: readonly RiskPosition[];
  seenTradeIds: readonly string[];
}>;
export type ExposureUpdate = Pick<
  RiskPosition,
  | "remainingLots"
  | "realizedNetPaise"
  | "unrealizedNetPaise"
  | "reservedRiskPaise"
  | "reservedCashPaise"
>;
export type EntryRequest = Readonly<
  Pick<
    PaperRiskInput,
    | "nowSec"
    | "quoteSec"
    | "capitalPaise"
    | "entryPaise"
    | "stopPaise"
    | "slipPerUnitPerFillPaise"
    | "roundTripFeesPaise"
    | "unitsPerLot"
    | "maxLots"
  > & {
    tradeId: string;
    contractId: string;
    cashBeforeReservationsPaise: number;
  }
>;
export type EntryAuthorization =
  | {
      allowed: true;
      state: DailyRiskState;
      lots: number;
      modeledRiskPaise: number;
    }
  | { allowed: false; state: DailyRiskState; lots: 0; reason: DailyRejection };

function istDate(nowSec: number): Date {
  positive(nowSec, "timestamp");
  const date = new Date(
    safe((BigInt(nowSec) + 19_800n) * 1000n, "timestamp range"),
  );
  if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() > 9999)
    throw new RangeError("timestamp range");
  return date;
}
export function istSessionDay(nowSec: number): string {
  return istDate(nowSec).toISOString().slice(0, 10);
}
function validateLimits(limits: DailyLimits): void {
  positive(limits.riskBps, "riskBps");
  if (limits.riskBps > 10_000) throw new RangeError("riskBps");
  positive(limits.dailyLossLimitPaise, "daily loss");
  positive(limits.maxTrades, "trade cap");
  positive(limits.maxConsecutiveLosses, "loss streak cap");
  positive(limits.maxQuoteAgeSec, "quote age");
  nonnegative(limits.cooldownSec, "cooldown");
  const open = nonnegative(
    limits.sessionOpenSec ?? 9 * 3600 + 15 * 60,
    "session open",
  );
  const close = positive(
    limits.sessionCloseSec ?? 15 * 3600 + 30 * 60,
    "session close",
  );
  if (close > 86_400 || open >= close) throw new RangeError("session window");
}
function inSession(nowSec: number, limits: DailyLimits): boolean {
  const date = istDate(nowSec);
  const seconds =
    date.getUTCHours() * 3600 +
    date.getUTCMinutes() * 60 +
    date.getUTCSeconds();
  return (
    date.getUTCDay() >= 1 &&
    date.getUTCDay() <= 5 &&
    seconds >= (limits.sessionOpenSec ?? 9 * 3600 + 15 * 60) &&
    seconds < (limits.sessionCloseSec ?? 15 * 3600 + 30 * 60)
  );
}

/** Validate persisted risk state before considering it usable. No silent reset
 * of an unresolved position or invalid ledger on a date rollover. */
export function validateDailyRiskState(state: DailyRiskState): void {
  if (
    !state ||
    typeof state !== "object" ||
    state.sessionDay !== istSessionDay(state.nowSec) ||
    typeof state.halted !== "boolean" ||
    !Array.isArray(state.positions) ||
    !Array.isArray(state.seenTradeIds)
  )
    throw new RangeError("invalid saved risk ledger");
  integer(state.realizedNetPaise, "realized P&L");
  nonnegative(state.tradesToday, "trade count");
  nonnegative(state.consecutiveLosses, "loss streak");
  nonnegative(state.cooldownUntilSec, "cooldown");
  if (new Set(state.seenTradeIds).size !== state.seenTradeIds.length)
    throw new RangeError("duplicate seen trades");
  for (const id of state.seenTradeIds) nonblank(id, "seen trade ID");
  const ids = new Set<string>();
  for (const p of state.positions) {
    nonblank(p.tradeId, "trade ID");
    nonblank(p.contractId, "contract ID");
    if (
      ids.has(p.tradeId) ||
      !state.seenTradeIds.includes(p.tradeId) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(p.openedDay) ||
      p.openedDay > state.sessionDay
    )
      throw new RangeError("invalid saved position identity");
    ids.add(p.tradeId);
    nonnegative(p.revision, "revision");
    positive(p.remainingLots, "remaining");
    integer(p.realizedNetPaise, "realized");
    integer(p.unrealizedNetPaise, "unrealized");
    nonnegative(p.reservedRiskPaise, "risk");
    positive(p.reservedCashPaise, "cash");
  }
  dailyExposure(state);
}
export function createDailyRiskState(nowSec: number): DailyRiskState {
  return {
    nowSec,
    sessionDay: istSessionDay(nowSec),
    halted: false,
    realizedNetPaise: 0,
    tradesToday: 0,
    consecutiveLosses: 0,
    cooldownUntilSec: 0,
    positions: [],
    seenTradeIds: [],
  };
}
/** Roll on IST calendar date; preserve unresolved positions, IDs, and the kill switch. */
export function advanceDailyRisk(
  state: DailyRiskState,
  nowSec: number,
): DailyRiskState {
  if (nowSec < state.nowSec)
    throw new RangeError("out-of-order risk state timestamp");
  const sessionDay = istSessionDay(nowSec);
  if (sessionDay === state.sessionDay) return { ...state, nowSec };
  return {
    ...state,
    nowSec,
    sessionDay,
    realizedNetPaise: 0,
    tradesToday: 0,
    consecutiveLosses: 0,
    cooldownUntilSec: 0,
  };
}
export function setRiskHalt(
  state: DailyRiskState,
  halted: boolean,
  nowSec: number,
): DailyRiskState {
  if (typeof halted !== "boolean") throw new RangeError("halted");
  return { ...advanceDailyRisk(state, nowSec), halted };
}
export function dailyExposure(state: DailyRiskState) {
  return {
    realizedNetPaise: state.realizedNetPaise,
    unrealizedNetPaise: sum(state.positions.map((p) => p.unrealizedNetPaise)),
    reservedRiskPaise: sum(state.positions.map((p) => p.reservedRiskPaise)),
    reservedCashPaise: sum(state.positions.map((p) => p.reservedCashPaise)),
    openPositions: state.positions.length,
  };
}

/** Single atomic pure transition: evaluate Phase 1 and reserve the approved lots.
 * Caller must serialise transitions and commit the returned state before another entry. */
export function reservePaperEntry(
  previous: DailyRiskState,
  request: EntryRequest,
  limits: DailyLimits,
): EntryAuthorization {
  validateLimits(limits);
  const state = advanceDailyRisk(previous, request.nowSec);
  const reject = (reason: DailyRejection): EntryAuthorization => ({
    allowed: false,
    state,
    lots: 0,
    reason,
  });
  nonblank(request.tradeId, "trade ID");
  nonblank(request.contractId, "contract ID");
  nonnegative(request.cashBeforeReservationsPaise, "cash before reservations");
  if (state.halted) return reject("HALTED");
  if (!inSession(state.nowSec, limits)) return reject("OUTSIDE_SESSION");
  if (state.seenTradeIds.includes(request.tradeId))
    return reject("DUPLICATE_TRADE");
  if (state.positions.some((p) => p.openedDay !== state.sessionDay))
    return reject("UNRECONCILED_POSITION");
  if (state.nowSec < state.cooldownUntilSec) return reject("COOLDOWN");
  const exposure = dailyExposure(state);
  // Unrealized losses may veto an entry; unrealized gains never replenish risk.
  // Reserved stop risk is already counted by Phase 1, so don't double-count marks there.
  const unrealizedLoss = state.positions.reduce(
    (a, p) => a + BigInt(Math.max(0, -p.unrealizedNetPaise)),
    0n,
  );
  if (
    BigInt(Math.max(0, -state.realizedNetPaise)) + unrealizedLoss >=
    BigInt(limits.dailyLossLimitPaise)
  ) {
    return reject("DAILY_LOSS");
  }
  // Reserve the worse of the stop-model loss and the current marked loss
  // per position. A gap/late reconciliation may put a mark beyond its stop.
  // Taking max avoids counting the same open loss twice.
  const effectiveOpenRisk = state.positions.reduce(
    (total, p) =>
      total + BigInt(Math.max(p.reservedRiskPaise, -p.unrealizedNetPaise, 0)),
    0n,
  );
  if (
    effectiveOpenRisk >= BigInt(limits.dailyLossLimitPaise) ||
    BigInt(Math.max(0, -state.realizedNetPaise)) + effectiveOpenRisk >=
      BigInt(limits.dailyLossLimitPaise)
  )
    return reject("RISK_BUDGET");
  const decision = evaluatePaperRisk({
    halted: state.halted,
    nowSec: request.nowSec,
    quoteSec: request.quoteSec,
    maxQuoteAgeSec: limits.maxQuoteAgeSec,
    capitalPaise: request.capitalPaise,
    availableCashPaise: Math.max(
      0,
      request.cashBeforeReservationsPaise - exposure.reservedCashPaise,
    ),
    riskBps: limits.riskBps,
    dailyLossLimitPaise: limits.dailyLossLimitPaise,
    realizedNetPaise: state.realizedNetPaise,
    openRiskPaise: safe(effectiveOpenRisk),
    tradesToday: state.tradesToday,
    maxTrades: limits.maxTrades,
    consecutiveLosses: state.consecutiveLosses,
    maxConsecutiveLosses: limits.maxConsecutiveLosses,
    entryPaise: request.entryPaise,
    stopPaise: request.stopPaise,
    slipPerUnitPerFillPaise: request.slipPerUnitPerFillPaise,
    roundTripFeesPaise: request.roundTripFeesPaise,
    unitsPerLot: request.unitsPerLot,
    maxLots: request.maxLots,
  });
  if (!decision.allowed) return reject(decision.reason);
  const cash = safe(
    BigInt(decision.lots) *
      BigInt(request.unitsPerLot) *
      (BigInt(request.entryPaise) + BigInt(request.slipPerUnitPerFillPaise)) +
      BigInt(request.roundTripFeesPaise),
  );
  const position: RiskPosition = {
    tradeId: request.tradeId,
    contractId: request.contractId,
    openedDay: state.sessionDay,
    revision: 0,
    remainingLots: decision.lots,
    realizedNetPaise: 0,
    unrealizedNetPaise: 0,
    reservedRiskPaise: decision.modeledRiskPaise,
    reservedCashPaise: cash,
  };
  const next: DailyRiskState = {
    ...state,
    tradesToday: add(state.tradesToday, 1),
    positions: [...state.positions, position],
    seenTradeIds: [...state.seenTradeIds, request.tradeId],
  };
  dailyExposure(next);
  return {
    allowed: true,
    state: next,
    lots: decision.lots,
    modeledRiskPaise: decision.modeledRiskPaise,
  };
}

/** Apply cumulative trade exposure by strictly increasing revision. No entry gate
 * (halt, loss cap, cooldown, or time window) can block a protective exit. */
export function updateRiskPosition(
  previous: DailyRiskState,
  tradeId: string,
  revision: number,
  update: ExposureUpdate,
  nowSec: number,
  limits: DailyLimits,
): DailyRiskState {
  validateLimits(limits);
  const state = advanceDailyRisk(previous, nowSec);
  const position = state.positions.find((p) => p.tradeId === tradeId);
  if (!position || positive(revision, "revision") !== add(position.revision, 1))
    throw new RangeError("unknown position or duplicate/out-of-order revision");
  integer(update.realizedNetPaise, "realized");
  integer(update.unrealizedNetPaise, "unrealized");
  nonnegative(update.remainingLots, "remaining lots");
  nonnegative(update.reservedRiskPaise, "reserved risk");
  nonnegative(update.reservedCashPaise, "reserved cash");
  if (
    update.remainingLots > position.remainingLots ||
    update.reservedRiskPaise > position.reservedRiskPaise ||
    update.reservedCashPaise > position.reservedCashPaise
  )
    throw new RangeError("position exposure cannot increase");
  const closed = update.remainingLots === 0;
  if (!closed && update.reservedCashPaise === 0)
    throw new RangeError("open position must reserve cash");
  if (
    closed &&
    (update.reservedRiskPaise !== 0 ||
      update.reservedCashPaise !== 0 ||
      update.unrealizedNetPaise !== 0)
  )
    throw new RangeError("closed position must release exposure");
  const realized = safe(
    BigInt(state.realizedNetPaise) +
      BigInt(update.realizedNetPaise) -
      BigInt(position.realizedNetPaise),
  );
  const loss = closed && update.realizedNetPaise < 0;
  const next: DailyRiskState = {
    ...state,
    realizedNetPaise: realized,
    positions: closed
      ? state.positions.filter((p) => p.tradeId !== tradeId)
      : state.positions.map((p) =>
          p.tradeId === tradeId
            ? {
                ...p,
                revision,
                remainingLots: update.remainingLots,
                realizedNetPaise: update.realizedNetPaise,
                unrealizedNetPaise: update.unrealizedNetPaise,
                reservedRiskPaise: update.reservedRiskPaise,
                reservedCashPaise: update.reservedCashPaise,
              }
            : p,
        ),
    consecutiveLosses: closed
      ? loss
        ? add(state.consecutiveLosses, 1)
        : 0
      : state.consecutiveLosses,
    cooldownUntilSec: loss
      ? Math.max(state.cooldownUntilSec, add(nowSec, limits.cooldownSec))
      : state.cooldownUntilSec,
  };
  dailyExposure(next);
  return next;
}
