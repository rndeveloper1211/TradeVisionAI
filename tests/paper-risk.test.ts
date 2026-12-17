import { describe, expect, it } from "vitest";
import {
  evaluatePaperRisk,
  type PaperRiskInput,
  type PaperRiskDecision,
} from "../src/shared/paper-risk";

const base: PaperRiskInput = Object.freeze({
  halted: false,
  nowSec: 1_700_000_000,
  quoteSec: 1_699_999_995,
  maxQuoteAgeSec: 10,
  capitalPaise: 1_000_000,
  availableCashPaise: 100_000,
  riskBps: 100,
  dailyLossLimitPaise: 30_000,
  realizedNetPaise: -2_000,
  openRiskPaise: 1_000,
  tradesToday: 1,
  maxTrades: 5,
  consecutiveLosses: 1,
  maxConsecutiveLosses: 3,
  entryPaise: 2_000,
  stopPaise: 1_700,
  slipPerUnitPerFillPaise: 10,
  roundTripFeesPaise: 200,
  unitsPerLot: 10,
  maxLots: 10,
});

const evaluate = (patch: Partial<PaperRiskInput> = {}) =>
  evaluatePaperRisk({ ...base, ...patch });

type RejectReason = Extract<PaperRiskDecision, { allowed: false }>["reason"];
const rejected = (reason: RejectReason): PaperRiskDecision => ({
  allowed: false,
  lots: 0,
  reason,
});
const allowed = (
  lots: number,
  modeledRiskPaise: number,
): PaperRiskDecision => ({
  allowed: true,
  lots,
  modeledRiskPaise,
});

describe("paper risk entry sizing", () => {
  it("matches a hand-calculated example and is deterministic without mutation", () => {
    // Capital budget = 10,000; daily remaining = 27,000.
    // 3 lots: 3 * 10 * (2,000 - 1,700 + 2*10) + 200 = 9,800.
    // Cash = 3 * 10 * (2,000 + 10) + 200 = 60,500.
    // 4 lots would risk 13,000, outside the capital budget.
    expect(evaluatePaperRisk(base)).toEqual(allowed(3, 9_800));
    expect(evaluatePaperRisk(base)).toEqual(allowed(3, 9_800));
  });

  it("accepts exactly one lot at both risk and cash boundaries", () => {
    expect(
      evaluate({
        capitalPaise: 340_000,
        availableCashPaise: 20_300,
      }),
    ).toEqual(allowed(1, 3_400));
  });

  it("rejects one paise below the per-trade risk boundary", () => {
    expect(evaluate({ capitalPaise: 339_900 })).toEqual(
      rejected("RISK_BUDGET"),
    );
  });

  it("rejects one paise below the cash boundary", () => {
    expect(evaluate({ availableCashPaise: 20_299 })).toEqual(rejected("CASH"));
  });

  it("prioritizes risk over cash when both are insufficient", () => {
    expect(
      evaluate({ capitalPaise: 339_900, availableCashPaise: 20_299 }),
    ).toEqual(rejected("RISK_BUDGET"));
  });

  it("sizes two lots only when both budgets admit two lots", () => {
    expect(
      evaluate({ capitalPaise: 660_000, availableCashPaise: 40_400 }),
    ).toEqual(allowed(2, 6_600));
    expect(
      evaluate({ capitalPaise: 659_900, availableCashPaise: 40_400 }),
    ).toEqual(allowed(1, 3_400));
    expect(
      evaluate({ capitalPaise: 660_000, availableCashPaise: 40_399 }),
    ).toEqual(allowed(1, 3_400));
  });

  it("enforces maxLots even with ample cash and risk", () => {
    expect(evaluate({ maxLots: 2 })).toEqual(allowed(2, 6_600));
    expect(evaluate({ maxLots: 1 })).toEqual(allowed(1, 3_400));
  });

  it("floors fractional paise in the basis point budget", () => {
    // 339,999 * 100 / 10,000 = 3,399.99; not enough for 3,400.
    expect(evaluate({ capitalPaise: 339_999 })).toEqual(
      rejected("RISK_BUDGET"),
    );
  });

  it("rejects zero cash and zero floored risk capacity", () => {
    expect(evaluate({ availableCashPaise: 0 })).toEqual(rejected("CASH"));
    expect(evaluate({ capitalPaise: 9_999, riskBps: 1 })).toEqual(
      rejected("RISK_BUDGET"),
    );
  });

  it("charges fees once and includes both slippage fills in risk", () => {
    expect(
      evaluate({
        capitalPaise: 660_000,
        availableCashPaise: 40_400,
      }),
    ).toEqual(allowed(2, 6_600));
    // With no fees or slippage, 2 lots risk 2*10*300 = 6,000.
    expect(
      evaluate({
        capitalPaise: 600_000,
        availableCashPaise: 40_000,
        roundTripFeesPaise: 0,
        slipPerUnitPerFillPaise: 0,
      }),
    ).toEqual(allowed(2, 6_000));
    // Entry cash includes one fill's slippage, not two.
    expect(
      evaluate({
        capitalPaise: 640_000,
        availableCashPaise: 40_200,
        roundTripFeesPaise: 0,
      }),
    ).toEqual(allowed(2, 6_400));
  });

  it("subtracts both realized daily losses and previously reserved open risk", () => {
    expect(
      evaluate({
        dailyLossLimitPaise: 10_000,
        realizedNetPaise: -2_000,
        openRiskPaise: 1_400,
      }),
    ).toEqual(allowed(2, 6_600));
    expect(
      evaluate({
        dailyLossLimitPaise: 10_000,
        realizedNetPaise: -2_001,
        openRiskPaise: 1_400,
      }),
    ).toEqual(allowed(1, 3_400));
    expect(
      evaluate({
        dailyLossLimitPaise: 10_000,
        realizedNetPaise: -2_000,
        openRiskPaise: 4_600,
      }),
    ).toEqual(allowed(1, 3_400));
    expect(
      evaluate({
        dailyLossLimitPaise: 10_000,
        realizedNetPaise: -2_000,
        openRiskPaise: 4_601,
      }),
    ).toEqual(rejected("RISK_BUDGET"));
  });

  it("never expands daily budget with positive realized P&L", () => {
    const patch = { dailyLossLimitPaise: 7_600, openRiskPaise: 1_000 };
    expect(evaluate({ ...patch, realizedNetPaise: 0 })).toEqual(
      allowed(2, 6_600),
    );
    expect(evaluate({ ...patch, realizedNetPaise: 100_000 })).toEqual(
      allowed(2, 6_600),
    );
  });

  it("rejects exhausted or negative remaining daily risk", () => {
    expect(evaluate({ openRiskPaise: 28_000 })).toEqual(
      rejected("RISK_BUDGET"),
    );
    expect(evaluate({ openRiskPaise: 28_001 })).toEqual(
      rejected("RISK_BUDGET"),
    );
  });
});

describe("entry vetoes and quote freshness", () => {
  it("halts entry even if the quote is stale or limits are exceeded", () => {
    expect(evaluate({ halted: true, quoteSec: 1, tradesToday: 5 })).toEqual(
      rejected("HALTED"),
    );
  });

  it("accepts quote ages of zero and exactly maxQuoteAgeSec", () => {
    expect(evaluate({ quoteSec: base.nowSec })).toEqual(allowed(3, 9_800));
    expect(evaluate({ quoteSec: base.nowSec - 10 })).toEqual(allowed(3, 9_800));
  });

  it("rejects stale and future quotes", () => {
    expect(evaluate({ quoteSec: base.nowSec - 11 })).toEqual(
      rejected("STALE_QUOTE"),
    );
    expect(evaluate({ quoteSec: base.nowSec + 1 })).toEqual(
      rejected("STALE_QUOTE"),
    );
  });

  it.each([-30_000, -30_001])("blocks daily realized loss %i", (loss) => {
    expect(evaluate({ realizedNetPaise: loss })).toEqual(
      rejected("DAILY_LOSS"),
    );
  });

  it("allows one paise below the daily loss cap to reach the budget check", () => {
    expect(evaluate({ realizedNetPaise: -29_999, openRiskPaise: 0 })).toEqual(
      rejected("RISK_BUDGET"),
    );
  });

  it.each([5, 6])("blocks trade count %i at or above cap", (tradesToday) => {
    expect(evaluate({ tradesToday })).toEqual(rejected("TRADE_LIMIT"));
  });

  it.each([3, 4])("blocks loss streak %i at or above cap", (losses) => {
    expect(evaluate({ consecutiveLosses: losses })).toEqual(
      rejected("LOSS_STREAK"),
    );
  });

  it("accepts counts one below the caps and zero", () => {
    expect(evaluate({ tradesToday: 4, consecutiveLosses: 2 })).toEqual(
      allowed(3, 9_800),
    );
    expect(evaluate({ tradesToday: 0, consecutiveLosses: 0 })).toEqual(
      allowed(3, 9_800),
    );
  });

  it("uses deterministic veto precedence", () => {
    const capped = {
      realizedNetPaise: -30_000,
      tradesToday: 5,
      consecutiveLosses: 3,
    };
    expect(evaluate({ ...capped, quoteSec: 1 })).toEqual(
      rejected("STALE_QUOTE"),
    );
    expect(evaluate(capped)).toEqual(rejected("DAILY_LOSS"));
    expect(evaluate({ ...capped, realizedNetPaise: 0 })).toEqual(
      rejected("TRADE_LIMIT"),
    );
    expect(
      evaluate({ ...capped, realizedNetPaise: 0, tradesToday: 0 }),
    ).toEqual(rejected("LOSS_STREAK"));
  });
});

describe("malformed inputs", () => {
  const fields = Object.keys(base) as (keyof PaperRiskInput)[];
  const numericFields = fields.filter((field) => field !== "halted");

  it.each(
    [null, undefined, [], 0, "input", {}, Object.assign([], base)].map(
      (value) => [value] as const,
    ),
  )("rejects an invalid input object: %j", (input) => {
    expect(evaluatePaperRisk(input as PaperRiskInput)).toEqual(
      rejected("INVALID_INPUT"),
    );
  });

  it.each(fields)("rejects missing %s", (field) => {
    const input: Partial<PaperRiskInput> = { ...base };
    delete input[field];
    expect(evaluatePaperRisk(input as PaperRiskInput)).toEqual(
      rejected("INVALID_INPUT"),
    );
  });

  it.each(numericFields)("rejects malformed numeric field %s", (field) => {
    for (const value of [
      NaN,
      Infinity,
      -Infinity,
      1.5,
      Number.MAX_SAFE_INTEGER + 1,
      Number.MIN_SAFE_INTEGER - 1,
      "10",
      true,
      null,
      undefined,
      1n,
    ]) {
      const input = { ...base, [field]: value } as PaperRiskInput;
      expect(evaluatePaperRisk(input)).toEqual(rejected("INVALID_INPUT"));
    }
  });

  it.each(numericFields.filter((field) => field !== "realizedNetPaise"))(
    "rejects negative %s",
    (field) => {
      expect(evaluate({ [field]: -1 })).toEqual(rejected("INVALID_INPUT"));
    },
  );

  it.each([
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
  ] as const)("rejects zero %s", (field) => {
    expect(evaluate({ [field]: 0 })).toEqual(rejected("INVALID_INPUT"));
  });

  it.each([0, 1, "false", null, undefined])(
    "rejects non-boolean halted: %j",
    (halted) => {
      expect(
        evaluatePaperRisk({ ...base, halted } as unknown as PaperRiskInput),
      ).toEqual(rejected("INVALID_INPUT"));
    },
  );

  it("rejects stop at or above entry and out-of-range risk bps", () => {
    expect(evaluate({ stopPaise: base.entryPaise })).toEqual(
      rejected("INVALID_INPUT"),
    );
    expect(evaluate({ stopPaise: base.entryPaise + 1 })).toEqual(
      rejected("INVALID_INPUT"),
    );
    expect(evaluate({ riskBps: 10_001 })).toEqual(rejected("INVALID_INPUT"));
  });

  it("checks malformed inputs before halt or market vetoes", () => {
    expect(evaluate({ halted: true, entryPaise: -1 })).toEqual(
      rejected("INVALID_INPUT"),
    );
  });

  it("accepts the inclusive riskBps endpoints", () => {
    expect(evaluate({ capitalPaise: 34_000_000, riskBps: 1 })).toEqual(
      allowed(1, 3_400),
    );
    expect(evaluate({ capitalPaise: 3_400, riskBps: 10_000 })).toEqual(
      allowed(1, 3_400),
    );
  });
});

describe("exact integer arithmetic", () => {
  const max = Number.MAX_SAFE_INTEGER;

  it("computes an exact budget despite a large intermediate product", () => {
    expect(
      evaluate({
        capitalPaise: max,
        riskBps: 9_999,
        dailyLossLimitPaise: max,
        availableCashPaise: max,
        realizedNetPaise: 0,
        openRiskPaise: 0,
        entryPaise: 2,
        stopPaise: 1,
        slipPerUnitPerFillPaise: 0,
        roundTripFeesPaise: 0,
        unitsPerLot: 1,
        maxLots: max,
      }),
    ).toEqual(allowed(4_503_599_627_370_495, 4_503_599_627_370_495));
  });

  it("floors a very large capital budget exactly at the risk boundary", () => {
    // MAX_SAFE * 9999 / 10000 = 9,006,298,534,815,516.9009.
    const exact = 9_006_298_534_815_516;
    const patch = {
      capitalPaise: max,
      riskBps: 9_999,
      dailyLossLimitPaise: max,
      availableCashPaise: max,
      realizedNetPaise: 0,
      openRiskPaise: 0,
      stopPaise: 1,
      slipPerUnitPerFillPaise: 0,
      roundTripFeesPaise: 0,
      unitsPerLot: 1,
      maxLots: 1,
    };
    expect(evaluate({ ...patch, entryPaise: exact + 1 })).toEqual(
      allowed(1, exact),
    );
    expect(evaluate({ ...patch, entryPaise: exact + 2 })).toEqual(
      rejected("RISK_BUDGET"),
    );
  });

  it("fails closed when one-lot risk or cash including fees overflows", () => {
    expect(evaluate({ slipPerUnitPerFillPaise: max })).toEqual(
      rejected("INVALID_INPUT"),
    );
    expect(evaluate({ unitsPerLot: max })).toEqual(rejected("INVALID_INPUT"));
    expect(evaluate({ roundTripFeesPaise: max })).toEqual(
      rejected("INVALID_INPUT"),
    );
    // Even if risk per lot is small, cash must remain representable.
    expect(
      evaluate({
        entryPaise: max,
        stopPaise: max - 1,
        unitsPerLot: 1,
        slipPerUnitPerFillPaise: 0,
        roundTripFeesPaise: 1,
      }),
    ).toEqual(rejected("INVALID_INPUT"));
  });

  it("permits exactly MAX_SAFE cash without overflow", () => {
    expect(
      evaluate({
        capitalPaise: max,
        riskBps: 10_000,
        dailyLossLimitPaise: max,
        availableCashPaise: max,
        realizedNetPaise: 0,
        openRiskPaise: 0,
        entryPaise: max,
        stopPaise: 1,
        unitsPerLot: 1,
        slipPerUnitPerFillPaise: 0,
        roundTripFeesPaise: 0,
        maxLots: max,
      }),
    ).toEqual(allowed(1, max - 1));
  });

  it("rejects extreme signed loss and reserved risk without wrapping", () => {
    expect(
      evaluate({ realizedNetPaise: -max, dailyLossLimitPaise: max }),
    ).toEqual(rejected("DAILY_LOSS"));
    expect(evaluate({ openRiskPaise: max })).toEqual(rejected("RISK_BUDGET"));
  });

  it("matches an independent exhaustive lot search across small budgets", () => {
    // Finite cases use direct enumeration rather than quotient-based sizing.
    for (const fees of [0, 3, 11]) {
      for (const slip of [0, 1, 4]) {
        for (const cash of [0, 20, 50, 100, 200]) {
          for (const capital of [1, 11, 20, 50, 100]) {
            for (const reserve of [0, 7, 30]) {
              const input: PaperRiskInput = {
                ...base,
                capitalPaise: capital,
                availableCashPaise: cash,
                riskBps: 10_000,
                dailyLossLimitPaise: 50,
                realizedNetPaise: -3,
                openRiskPaise: reserve,
                entryPaise: 10,
                stopPaise: 7,
                unitsPerLot: 2,
                maxLots: 5,
                roundTripFeesPaise: fees,
                slipPerUnitPerFillPaise: slip,
              };
              const budget = Math.min(capital, 50 - 3 - reserve);
              const risk = (lots: number) => lots * 2 * (3 + 2 * slip) + fees;
              const cost = (lots: number) => lots * 2 * (10 + slip) + fees;
              let best = 0;
              for (let lots = 1; lots <= 5; lots++) {
                if (risk(lots) <= budget && cost(lots) <= cash) best = lots;
              }
              const expected =
                best > 0
                  ? allowed(best, risk(best))
                  : rejected(risk(1) > budget ? "RISK_BUDGET" : "CASH");
              expect(evaluatePaperRisk(input)).toEqual(expected);
            }
          }
        }
      }
    }
  });
});
