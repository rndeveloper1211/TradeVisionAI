import { initialStop, type StopConfig } from "./dynamic-stop";
import { riskAnalytics, type RiskAnalytics } from "./analytics";
import { nonblank, positive } from "./money";
import { candleCloseSec, type PremiumCandle } from "./premium-data";
import {
  advancePaperTrade,
  defaultTradeConfig,
  openPaperTrade,
  type PaperTradeState,
  type TradeConfig,
} from "./trade-management";

export type ResearchDataset = Readonly<{
  datasetId: string;
  source: string;
  licenseOrPermission: string;
  classification: "HISTORICAL_PREMIUM" | "SYNTHETIC_TEST";
  permittedForThisUse: boolean;
}>;
export type ResearchOpportunity = Readonly<{
  id: string;
  contractId: string;
  signalCloseSec: number;
  unitsPerLot: number;
  exitBySec?: number;
  candles: readonly PremiumCandle[];
}>;
export type ResearchVariant = Readonly<{
  distanceBasis?: "QUOTE" | "FILL";
  id: string;
  initialStop: StopConfig;
  management: Omit<TradeConfig, "unitsPerLot">;
}>;
export type ResearchOutcome =
  | {
      status: "CLOSED";
      opportunityId: string;
      trade: Omit<PaperTradeState, "history">;
    }
  | {
      status:
        | "MISSING_ENTRY"
        | "STOP_UNAVAILABLE"
        | "INCOMPLETE"
        | "INVALID_DATA";
      opportunityId: string;
      detail: string;
    };

export type ResearchComparison = Readonly<{
  dataset: ResearchDataset;
  opportunities: number;
  matchedOpportunityIds: readonly string[];
  variants: readonly {
    id: string;
    outcomes: readonly ResearchOutcome[];
    closedCount: number;
    allClosedAnalytics: RiskAnalytics | null;
    matchedAnalytics: RiskAnalytics | null;
  }[];
}>;

/** Research settings only. Each row varies one exit/stop rule against fixed baseline. */
export function standardRiskVariants(config: TradeConfig): ResearchVariant[] {
  const { unitsPerLot: _unitsPerLot, ...rest } = config;
  // Destructure for typing; lot size is supplied per opportunity.
  void _unitsPerLot;
  const { trailAfterTarget1, trailFromEntry, ...common } = rest;
  void trailAfterTarget1;
  void trailFromEntry;
  const base = { ...common, target1Lots: 0, breakEvenAfterTarget1: false };
  const bounds = { minDistancePaise: 100, maxDistancePaise: 2000 };
  const fixed: StopConfig = {
    ...bounds,
    method: { kind: "FIXED", distancePaise: config.initialStopDistancePaise },
  };
  return [
    { id: "fixed", initialStop: fixed, management: base },
    {
      id: "atr",
      initialStop: {
        ...bounds,
        method: { kind: "ATR", period: 14, multiplierBps: 20_000 },
      },
      management: base,
    },
    {
      id: "swing",
      initialStop: {
        ...bounds,
        method: { kind: "SWING", leftBars: 3, rightBars: 3, bufferPaise: 10 },
      },
      management: base,
    },
    {
      id: "break-even",
      initialStop: fixed,
      management: { ...base, breakEvenAfterTarget1: true },
    },
    {
      id: "trailing",
      initialStop: fixed,
      management: {
        ...base,
        trailAfterTarget1: { method: { kind: "FIXED", distancePaise: 500 } },
      },
    },
    {
      id: "partial",
      initialStop: fixed,
      management: { ...base, target1Lots: config.target1Lots },
    },
  ];
}
export function defaultResearchVariants(): ResearchVariant[] {
  return standardRiskVariants(defaultTradeConfig(1));
}

function replay(
  opportunity: ResearchOpportunity,
  variant: ResearchVariant,
): ResearchOutcome {
  const id = opportunity.id;
  const incomplete = (
    status: Exclude<ResearchOutcome["status"], "CLOSED">,
    detail: string,
  ): ResearchOutcome => ({ status, detail, opportunityId: id });
  // Signal must be known at the boundary; don't enter on a previous close or jump a missing bar.
  const i = opportunity.candles.findIndex(
    (b) => b.openSec === opportunity.signalCloseSec,
  );
  if (i < 0)
    return incomplete(
      "MISSING_ENTRY",
      "No premium opening print at the signal boundary",
    );
  const entry = opportunity.candles[i]!;
  const history = opportunity.candles.slice(0, i);
  try {
    if (
      entry.contractId !== opportunity.contractId ||
      entry.kind !== "OPTION_PREMIUM"
    )
      throw new RangeError("entry contract");
    const offset =
      variant.distanceBasis === "FILL"
        ? variant.management.slipPerUnitPerFillPaise
        : 0;
    const stop = initialStop({
      contractId: opportunity.contractId,
      asOfSec: opportunity.signalCloseSec,
      entryPaise: entry.openPaise + offset,
      config: variant.initialStop,
      history,
    });
    if (!stop.allowed) return incomplete("STOP_UNAVAILABLE", stop.reason);
    let trade = openPaperTrade({
      tradeId: opportunity.id,
      contractId: opportunity.contractId,
      entrySec: entry.openSec,
      durationSec: entry.durationSec,
      entryPaise: entry.openPaise,
      initialStopPaise: stop.stopPaise,
      exitBySec: opportunity.exitBySec,
      config: {
        ...variant.management,
        unitsPerLot: opportunity.unitsPerLot,
        target1DistancePaise: variant.management.target1DistancePaise + offset,
        target2DistancePaise: variant.management.target2DistancePaise + offset,
      },
      history,
    });
    for (const candle of opportunity.candles.slice(i)) {
      if (candle.openSec > trade.nextOpenSec)
        return incomplete("INCOMPLETE", "Missing premium candle before exit");
      trade = advancePaperTrade(trade, candle, candleCloseSec(candle));
      if (trade.remainingLots === 0) {
        // Avoid retaining a copy of the entire premium history in each result.
        const { history: _history, ...closed } = trade;
        void _history;
        return { status: "CLOSED", opportunityId: id, trade: closed };
      }
    }
    return incomplete("INCOMPLETE", "No completed exit in supplied data");
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return incomplete("INVALID_DATA", error.message);
  }
}

/** Compare the same externally confirmed signal stream; matched metrics use
 * only opportunities closed under every variant. No parameter optimization. */
export function compareRiskVariants(
  input: Readonly<{
    dataset: ResearchDataset;
    opportunities: readonly ResearchOpportunity[];
    variants: readonly ResearchVariant[];
    startingCapitalPaise: number;
  }>,
): ResearchComparison {
  const { dataset, variants, startingCapitalPaise } = input;
  nonblank(dataset.datasetId, "dataset ID");
  nonblank(dataset.source, "dataset source");
  nonblank(dataset.licenseOrPermission, "dataset license/permission");
  if (
    dataset.permittedForThisUse !== true ||
    !["HISTORICAL_PREMIUM", "SYNTHETIC_TEST"].includes(dataset.classification)
  ) {
    throw new RangeError("dataset use not permitted or unclassified");
  }
  positive(startingCapitalPaise, "starting capital");
  if (!variants.length) throw new RangeError("no comparison variants");
  const variantIds = new Set<string>();
  for (const v of variants) {
    nonblank(v.id, "variant id");
    if (variantIds.has(v.id)) throw new RangeError("duplicate variant id");
    variantIds.add(v.id);
  }
  const ids = new Set<string>();
  for (const o of input.opportunities) {
    nonblank(o.id, "opportunity id");
    nonblank(o.contractId, "contract ID");
    positive(o.signalCloseSec, "signal close");
    positive(o.unitsPerLot, "lot size");
    if (ids.has(o.id)) throw new RangeError("duplicate opportunity id");
    ids.add(o.id);
  }
  const opportunities = [...input.opportunities].sort(
    (a, b) =>
      a.signalCloseSec - b.signalCloseSec ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const raw = variants.map((v) => ({
    id: v.id,
    outcomes: opportunities.map((o) => replay(o, v)),
  }));
  const matchedOpportunityIds = opportunities
    .filter((_, i) => raw.every((v) => v.outcomes[i]?.status === "CLOSED"))
    .map((o) => o.id);
  const matched = new Set(matchedOpportunityIds);
  const metrics = (
    outcomes: readonly ResearchOutcome[],
    selected?: Set<string>,
  ): RiskAnalytics | null => {
    const pnl = outcomes
      .filter(
        (o): o is Extract<ResearchOutcome, { status: "CLOSED" }> =>
          o.status === "CLOSED" && (!selected || selected.has(o.opportunityId)),
      )
      .sort((a, b) => {
        const endA = a.trade.exits[a.trade.exits.length - 1]!.eventSec;
        const endB = b.trade.exits[b.trade.exits.length - 1]!.eventSec;
        return (
          endA - endB ||
          (a.opportunityId < b.opportunityId
            ? -1
            : a.opportunityId > b.opportunityId
              ? 1
              : 0)
        );
      })
      .map((o) => o.trade.realizedNetPaise);
    return pnl.length ? riskAnalytics(pnl, startingCapitalPaise) : null;
  };
  return {
    dataset: { ...dataset },
    opportunities: opportunities.length,
    matchedOpportunityIds,
    variants: raw.map((v) => ({
      ...v,
      closedCount: v.outcomes.filter((o) => o.status === "CLOSED").length,
      allClosedAnalytics: metrics(v.outcomes),
      matchedAnalytics: metrics(v.outcomes, matched),
    })),
  };
}
