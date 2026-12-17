# TradeVision AI | Independent paper risk module

Implement the isolated risk checks below in TypeScript. The other Codex session owns the execution engine, trade journal, strategy logic, market feeds and UI. Work on a separate copy or branch. Return only your module, tests and short integration notes. If you cannot access the repository, provide the two complete files in your response. This task needs no broker data.

## Ownership

- Create only `src/shared/paper-risk.ts` and `tests/paper-risk.test.ts`. Do not modify other files, manifests, lockfiles or existing code. No extra dependencies.
- Use strict TypeScript with noUncheckedIndexedAccess and Vitest. Keep evaluation pure and deterministic. Do not open desktop windows, contact brokers, send orders, access secrets or enable execution.
- Run only the new test file in the separate workspace if dependencies are available. Report exact commands, results and remaining assumptions. Do not merge or push.

## Contract

Export `evaluatePaperRisk(input: PaperRiskInput): PaperRiskDecision` and the named types below. Use integer paise for money. All thresholds are caller supplied.

```ts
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
  | { allowed: false; lots: 0; reason: "INVALID_INPUT" | "HALTED" |
      "STALE_QUOTE" | "DAILY_LOSS" | "TRADE_LIMIT" | "LOSS_STREAK" |
      "RISK_BUDGET" | "CASH" };
```

## Rules and acceptance

1. Apply only to opening a new simulated long option position. A halt blocks new entries. Never block protective exits. Treat spot levels and premium prices as separate quantities. The caller supplies premium prices here.
2. Reject malformed inputs, missing values, fractional or unsafe integers, negative values except signed realized P&L, zero capital, zero timestamps, zero limits, zero lot size, riskBps outside 1–10000 and prices outside 0 < stop < entry. Fail closed on overflow. Future quotes and age exceeding the allowed seconds are stale.
3. Reject a daily loss at or past the limit, trade count at or past the cap, and losing streak at or past its cap. Gains cannot expand the daily budget.
4. Compute remaining daily budget as daily limit minus realized losses minus reserved open risk. Use the lesser of that and floor(capital × riskBps / 10000). Modeled loss for L lots is L × unitsPerLot × (entry − stop + 2 × per-fill slippage) + round-trip fees. Cash required is L × unitsPerLot × (entry + per-fill slippage) + round-trip fees.
5. Choose the largest whole lot count within both budgets and maxLots. Do not round up. When even one lot fails, report RISK_BUDGET before CASH if both fail. Treat fees as one fixed total per proposed trade. Explain that gaps can exceed the modeled stop loss.
6. Test both exact boundaries and one-paise failures, stale and future quotes, malformed inputs, zero risk capacity, reserved risk, all vetoes, fees charged once, slippage charged twice, and one vs two lots. Include at least one hand-calculated example. No fixed trading recommendations or changes to strategy thresholds.
