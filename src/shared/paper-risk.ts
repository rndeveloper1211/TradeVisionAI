// Entry-only checks for simulated long option positions, in integer paise.
// Protective exits must bypass this evaluator. Gaps can exceed modeled stop loss.
export type PaperRiskInput = {
  halted: boolean;
  nowSec: number;
  quoteSec: number;
  maxQuoteAgeSec: number;
  capitalPaise: number;
  availableCashPaise: number;
  riskBps: number;
  dailyLossLimitPaise: number;
  realizedNetPaise: number;
  openRiskPaise: number;
  tradesToday: number;
  maxTrades: number;
  consecutiveLosses: number;
  maxConsecutiveLosses: number;
  entryPaise: number;
  stopPaise: number;
  slipPerUnitPerFillPaise: number;
  roundTripFeesPaise: number;
  unitsPerLot: number;
  maxLots: number;
};

export type PaperRiskDecision =
  | { allowed: true; lots: number; modeledRiskPaise: number }
  | {
      allowed: false;
      lots: 0;
      reason:
        | "INVALID_INPUT"
        | "HALTED"
        | "STALE_QUOTE"
        | "DAILY_LOSS"
        | "TRADE_LIMIT"
        | "LOSS_STREAK"
        | "RISK_BUDGET"
        | "CASH";
    };

type RejectReason = Extract<PaperRiskDecision, { allowed: false }>["reason"];

const reject = (reason: RejectReason): PaperRiskDecision => ({
  allowed: false,
  lots: 0,
  reason,
});

const positiveFields = [
  "nowSec",
  "quoteSec",
  "maxQuoteAgeSec",
  "capitalPaise",
  "riskBps",
  "dailyLossLimitPaise",
  "maxTrades",
  "maxConsecutiveLosses",
  "entryPaise",
  "stopPaise",
  "unitsPerLot",
  "maxLots",
] as const;

const nonNegativeFields = [
  "availableCashPaise",
  "openRiskPaise",
  "tradesToday",
  "consecutiveLosses",
  "slipPerUnitPerFillPaise",
  "roundTripFeesPaise",
] as const;

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const min = (a: bigint, b: bigint): bigint => (a < b ? a : b);

function validInput(input: PaperRiskInput): boolean {
  if (
    typeof input !== "object" ||
    input === null ||
    Array.isArray(input) ||
    !Object.hasOwn(input, "halted") ||
    typeof input.halted !== "boolean"
  ) {
    return false;
  }

  for (const field of positiveFields) {
    if (
      !Object.hasOwn(input, field) ||
      !Number.isSafeInteger(input[field]) ||
      input[field] <= 0
    ) {
      return false;
    }
  }
  for (const field of nonNegativeFields) {
    if (
      !Object.hasOwn(input, field) ||
      !Number.isSafeInteger(input[field]) ||
      input[field] < 0
    ) {
      return false;
    }
  }

  return (
    Object.hasOwn(input, "realizedNetPaise") &&
    Number.isSafeInteger(input.realizedNetPaise) &&
    input.riskBps <= 10_000 &&
    input.stopPaise < input.entryPaise
  );
}

/**
 * Evaluate the largest affordable whole-lot new paper entry.
 * The caller supplies option premium (not spot) prices and all limits,
 * and must atomically reserve risk/cash before accepting another entry.
 */
export function evaluatePaperRisk(input: PaperRiskInput): PaperRiskDecision {
  if (!validInput(input)) return reject("INVALID_INPUT");
  if (input.halted) return reject("HALTED");
  if (
    input.quoteSec > input.nowSec ||
    input.nowSec - input.quoteSec > input.maxQuoteAgeSec
  ) {
    return reject("STALE_QUOTE");
  }

  // Exact intermediates even when capital * riskBps exceeds a safe number.
  // Do not let profitable closed trades replenish the daily loss allowance.
  const realizedLoss = BigInt(Math.max(0, -input.realizedNetPaise));
  const dailyLimit = BigInt(input.dailyLossLimitPaise);
  if (realizedLoss >= dailyLimit) return reject("DAILY_LOSS");
  if (input.tradesToday >= input.maxTrades) return reject("TRADE_LIMIT");
  if (input.consecutiveLosses >= input.maxConsecutiveLosses) {
    return reject("LOSS_STREAK");
  }

  const dailyRemaining =
    dailyLimit - realizedLoss - BigInt(input.openRiskPaise);
  const tradeBudget =
    (BigInt(input.capitalPaise) * BigInt(input.riskBps)) / 10_000n;
  const riskBudget = min(dailyRemaining, tradeBudget);
  const cash = BigInt(input.availableCashPaise);

  const units = BigInt(input.unitsPerLot);
  const entry = BigInt(input.entryPaise);
  const stop = BigInt(input.stopPaise);
  const slip = BigInt(input.slipPerUnitPerFillPaise);
  const fees = BigInt(input.roundTripFeesPaise);
  const riskPerLot = units * (entry - stop + 2n * slip);
  const cashPerLot = units * (entry + slip);

  // One-lot totals must be representable as safe integer paise. Reject
  // unrepresentable money values rather than rounding or truncating them.
  if (riskPerLot + fees > MAX_SAFE || cashPerLot + fees > MAX_SAFE) {
    return reject("INVALID_INPUT");
  }
  if (riskBudget < riskPerLot + fees) return reject("RISK_BUDGET");
  if (cash < cashPerLot + fees) return reject("CASH");

  // Fees are a single fixed cost for the entire proposed trade.
  const lots = min(
    min((riskBudget - fees) / riskPerLot, (cash - fees) / cashPerLot),
    BigInt(input.maxLots),
  );

  // Lots are bounded by maxLots; total risk and cash are bounded by their
  // safe-integer budgets, so converting these returned values is exact.
  return {
    allowed: true,
    lots: Number(lots),
    modeledRiskPaise: Number(lots * riskPerLot + fees),
  };
}
