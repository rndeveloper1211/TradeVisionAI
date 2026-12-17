import { add, integer, nonblank, nonnegative, positive, safe } from "./money";
import {
  candleCloseSec,
  completedPremiumHistory,
  validatePremiumCandle,
  type PremiumCandle,
} from "./premium-data";
import {
  tightenStop,
  validateTrailConfig,
  type TrailConfig,
} from "./trailing-stop";

export type TradeConfig = Readonly<{
  lots: number;
  unitsPerLot: number;
  initialStopDistancePaise: number;
  target1DistancePaise: number;
  target2DistancePaise: number;
  target1Lots: number;
  breakEvenAfterTarget1: boolean;
  breakEvenOffsetPaise: number;
  trailAfterTarget1?: TrailConfig;
  trailFromEntry?: TrailConfig;
  maxHoldSec: number;
  slipPerUnitPerFillPaise: number;
  roundTripFeesPaise: number;
}>;

/** Research defaults, not trading recommendations. Lot size is required from the instrument master. */
export function defaultTradeConfig(unitsPerLot: number): TradeConfig {
  return {
    lots: 2,
    unitsPerLot: positive(unitsPerLot, "units per lot"),
    initialStopDistancePaise: 500,
    target1DistancePaise: 700,
    target2DistancePaise: 1500,
    target1Lots: 1,
    breakEvenAfterTarget1: false,
    breakEvenOffsetPaise: 0,
    maxHoldSec: 900,
    slipPerUnitPerFillPaise: 0,
    roundTripFeesPaise: 0,
  };
}
export type ExitReason =
  | "STOP"
  | "TARGET_1"
  | "TARGET_2"
  | "TIME"
  | "PROTECTIVE";
export type ExitFill = Readonly<{
  reason: ExitReason;
  lots: number;
  referencePaise: number;
  fillPaise: number;
  eventSec: number;
  observedSec: number;
  atOpen: boolean;
  quoteSec?: number;
  netBeforeFeesPaise: number;
}>;
export type PaperTradeState = Readonly<{
  tradeId: string;
  contractId: string;
  entrySec: number;
  durationSec: number;
  entryPaise: number;
  entryFillPaise: number;
  initialStopPaise: number;
  stopPaise: number;
  target1Paise: number;
  target2Paise: number;
  deadlineSec: number;
  config: TradeConfig;
  remainingLots: number;
  target1Hit: boolean;
  highWaterPaise: number;
  realizedNetPaise: number;
  lastMarkPaise: number;
  nextOpenSec: number;
  lastObservedSec: number;
  history: readonly PremiumCandle[];
  exits: readonly ExitFill[];
  ambiguousBars: number;
}>;

function checkConfig(c: TradeConfig): void {
  positive(c.lots, "lots");
  positive(c.unitsPerLot, "units per lot");
  positive(c.initialStopDistancePaise, "initial stop distance");
  positive(c.target1DistancePaise, "target1");
  positive(c.target2DistancePaise, "target2");
  nonnegative(c.target1Lots, "target1 lots");
  if (
    c.target1Lots >= c.lots ||
    c.target2DistancePaise <= c.target1DistancePaise
  )
    throw new RangeError("targets or partial lots");
  if (typeof c.breakEvenAfterTarget1 !== "boolean")
    throw new RangeError("breakEvenAfterTarget1");
  nonnegative(c.breakEvenOffsetPaise, "break-even offset");
  positive(c.maxHoldSec, "max hold");
  nonnegative(c.slipPerUnitPerFillPaise, "slippage");
  nonnegative(c.roundTripFeesPaise, "fees");
  if (c.trailAfterTarget1) validateTrailConfig(c.trailAfterTarget1);
  if (c.trailFromEntry) validateTrailConfig(c.trailFromEntry);
}
function units(lots: number, c: TradeConfig): bigint {
  return BigInt(nonnegative(lots, "lots")) * BigInt(c.unitsPerLot);
}
function exitPrice(p: number, c: TradeConfig): number {
  // Long option premium cannot execute below zero.
  return Math.max(0, p - c.slipPerUnitPerFillPaise);
}

export function openPaperTrade(
  input: Readonly<{
    tradeId: string;
    contractId: string;
    entrySec: number;
    durationSec: number;
    entryPaise: number;
    initialStopPaise?: number;
    exitBySec?: number;
    config: TradeConfig;
    history?: readonly PremiumCandle[];
  }>,
): PaperTradeState {
  const config = structuredClone(input.config);
  checkConfig(config);
  nonblank(input.tradeId, "trade ID");
  nonblank(input.contractId, "contract ID");
  positive(input.entrySec, "entry time");
  positive(input.durationSec, "bar duration");
  positive(input.entryPaise, "entry premium");
  if (config.maxHoldSec % input.durationSec !== 0)
    throw new RangeError("deadline must align to candle closes");
  let deadlineSec = add(input.entrySec, config.maxHoldSec);
  if (input.exitBySec !== undefined) {
    positive(input.exitBySec, "session exit time");
    if (
      input.exitBySec <= input.entrySec ||
      (input.exitBySec - input.entrySec) % input.durationSec !== 0
    )
      throw new RangeError("session exit must align to a later candle close");
    deadlineSec = Math.min(deadlineSec, input.exitBySec);
  }
  const initialStopPaise =
    input.initialStopPaise ??
    input.entryPaise - config.initialStopDistancePaise;
  positive(initialStopPaise, "initial stop");
  if (initialStopPaise >= input.entryPaise)
    throw new RangeError("stop must be below entry premium");
  const entryFillPaise = add(input.entryPaise, config.slipPerUnitPerFillPaise);
  const totalUnits = units(config.lots, config);
  // Validate cash and conservative Phase 1 modeled loss (including two fills).
  safe(totalUnits * BigInt(entryFillPaise) + BigInt(config.roundTripFeesPaise));
  safe(
    totalUnits *
      (BigInt(input.entryPaise - initialStopPaise) +
        2n * BigInt(config.slipPerUnitPerFillPaise)) +
      BigInt(config.roundTripFeesPaise),
  );
  const history = completedPremiumHistory(
    input.history ?? [],
    input.contractId,
    input.entrySec,
  ).map((b) => ({ ...b }));
  return {
    tradeId: input.tradeId,
    contractId: input.contractId,
    entrySec: input.entrySec,
    durationSec: input.durationSec,
    entryPaise: input.entryPaise,
    entryFillPaise,
    initialStopPaise,
    stopPaise: initialStopPaise,
    target1Paise: add(input.entryPaise, config.target1DistancePaise),
    target2Paise: add(input.entryPaise, config.target2DistancePaise),
    deadlineSec,
    config,
    remainingLots: config.lots,
    target1Hit: false,
    highWaterPaise: input.entryPaise,
    realizedNetPaise: safe(-BigInt(config.roundTripFeesPaise)),
    lastMarkPaise: input.entryPaise,
    nextOpenSec: input.entrySec,
    lastObservedSec: input.entrySec,
    history,
    exits: [],
    ambiguousBars: 0,
  };
}

/** Quote-to-liquidation P&L after adverse exit slippage. Fees have already been charged once. */
export function tradeExposure(state: PaperTradeState): Readonly<{
  remainingLots: number;
  realizedNetPaise: number;
  unrealizedNetPaise: number;
  reservedRiskPaise: number;
  reservedCashPaise: number;
}> {
  const n = units(state.remainingLots, state.config);
  const risk = Math.max(
    0,
    state.entryFillPaise - exitPrice(state.stopPaise, state.config),
  );
  return {
    remainingLots: state.remainingLots,
    realizedNetPaise: state.realizedNetPaise,
    unrealizedNetPaise: safe(
      n *
        BigInt(
          exitPrice(state.lastMarkPaise, state.config) - state.entryFillPaise,
        ),
    ),
    reservedRiskPaise: safe(n * BigInt(risk)),
    reservedCashPaise: safe(n * BigInt(state.entryFillPaise)),
  };
}

/** Process one completed candle. No current-bar tightened stop is retroactive.
 * If data is missing, throw and preserve the prior state for reconciliation. */
export function advancePaperTrade(
  state: PaperTradeState,
  bar: PremiumCandle,
  observedSec: number,
): PaperTradeState {
  if (state.remainingLots === 0) return state;
  validatePremiumCandle(bar, state.contractId);
  const closeSec = candleCloseSec(bar);
  positive(observedSec, "observation time");
  if (observedSec < closeSec) throw new RangeError("developing candle");
  if (observedSec < state.lastObservedSec)
    throw new RangeError("out-of-order observation");
  if (
    bar.openSec !== state.nextOpenSec ||
    bar.durationSec !== state.durationSec
  )
    throw new RangeError("missing, duplicate or wrong-interval candle");
  if (bar.openSec === state.entrySec && bar.openPaise !== state.entryPaise)
    throw new RangeError("entry must match candle open");

  let remaining = state.remainingLots;
  let realized = state.realizedNetPaise;
  let target1Hit = state.target1Hit;
  let ambiguous = state.ambiguousBars;
  let stop = state.stopPaise;
  const exits = [...state.exits];
  const c = state.config;
  const fill = (
    reason: ExitReason,
    lots: number,
    price: number,
    atOpen: boolean,
  ) => {
    if (lots === 0) return;
    if (lots > remaining) throw new RangeError("exit lots");
    const actual = exitPrice(price, c);
    const pnl = safe(units(lots, c) * BigInt(actual - state.entryFillPaise));
    realized = add(realized, pnl);
    exits.push({
      reason,
      lots,
      referencePaise: price,
      fillPaise: actual,
      eventSec: atOpen ? bar.openSec : closeSec,
      observedSec,
      atOpen,
      netBeforeFeesPaise: pnl,
    });
    remaining -= lots;
  };
  const first = (atOpen: boolean) => {
    if (target1Hit) return;
    target1Hit = true;
    fill("TARGET_1", c.target1Lots, state.target1Paise, atOpen);
  };

  // Definite opening prints precede ambiguous intrabar movement.
  if (bar.openPaise <= stop) {
    fill("STOP", remaining, bar.openPaise, true);
  } else if (bar.openSec >= state.deadlineSec) {
    fill("TIME", remaining, bar.openPaise, true);
  } else {
    if (bar.openPaise >= state.target1Paise) first(true);
    if (bar.openPaise >= state.target2Paise)
      fill("TARGET_2", remaining, state.target2Paise, true);
    if (remaining > 0) {
      if (bar.lowPaise <= stop) {
        if (
          (!target1Hit && bar.highPaise >= state.target1Paise) ||
          bar.highPaise >= state.target2Paise
        )
          ambiguous++;
        fill("STOP", remaining, stop, false);
      } else {
        if (bar.highPaise >= state.target1Paise) first(false);
        if (bar.highPaise >= state.target2Paise)
          fill("TARGET_2", remaining, state.target2Paise, false);
        if (remaining > 0 && closeSec >= state.deadlineSec)
          fill("TIME", remaining, bar.closePaise, false);
      }
    }
  }

  const history = [...state.history, { ...bar }];
  const highWater = Math.max(state.highWaterPaise, bar.highPaise);
  if (remaining > 0) {
    if (target1Hit && c.breakEvenAfterTarget1) {
      // Optional offset above actual entry fill; caller can include residual costs.
      const candidate = add(state.entryFillPaise, c.breakEvenOffsetPaise);
      stop = Math.max(stop, Math.min(candidate, bar.closePaise - 1));
    }
    const trails = [
      c.trailFromEntry,
      target1Hit ? c.trailAfterTarget1 : undefined,
    ];
    for (const config of trails) {
      if (config)
        stop = tightenStop({
          contractId: state.contractId,
          asOfSec: closeSec,
          entryPaise: state.entryFillPaise,
          previousStopPaise: stop,
          highWaterPaise: highWater,
          latestClosePaise: bar.closePaise,
          history,
          config,
        });
    }
  }
  const next: PaperTradeState = {
    ...state,
    remainingLots: remaining,
    realizedNetPaise: integer(realized, "realized"),
    stopPaise: stop,
    target1Hit,
    highWaterPaise: highWater,
    lastMarkPaise: bar.closePaise,
    nextOpenSec: closeSec,
    lastObservedSec: observedSec,
    history,
    exits,
    ambiguousBars: ambiguous,
  };
  tradeExposure(next); // fail closed on exposure overflow before returning
  return next;
}

/** Explicit simulated protective liquidation using a fresh, identified premium quote.
 * This is not a reconstruction of the missing candle path and never checks entry vetoes. */
export function closePaperTradeAtQuote(
  state: PaperTradeState,
  quote: Readonly<{
    kind: "OPTION_PREMIUM";
    contractId: string;
    quoteSec: number;
    nowSec: number;
    premiumPaise: number;
    maxQuoteAgeSec: number;
  }>,
): PaperTradeState {
  if (state.remainingLots === 0) return state;
  positive(quote.quoteSec, "quote time");
  positive(quote.nowSec, "now");
  positive(quote.maxQuoteAgeSec, "quote age");
  positive(quote.premiumPaise, "premium quote");
  if (
    quote.kind !== "OPTION_PREMIUM" ||
    quote.contractId !== state.contractId ||
    quote.quoteSec < state.nextOpenSec ||
    quote.nowSec < state.lastObservedSec ||
    quote.quoteSec > quote.nowSec ||
    quote.nowSec - quote.quoteSec > quote.maxQuoteAgeSec
  )
    throw new RangeError("invalid protective premium quote");
  const fillPaise = exitPrice(quote.premiumPaise, state.config);
  const net = safe(
    units(state.remainingLots, state.config) *
      BigInt(fillPaise - state.entryFillPaise),
  );
  const fill: ExitFill = {
    reason: "PROTECTIVE",
    lots: state.remainingLots,
    referencePaise: quote.premiumPaise,
    fillPaise,
    eventSec: quote.quoteSec,
    observedSec: quote.nowSec,
    quoteSec: quote.quoteSec,
    atOpen: false,
    netBeforeFeesPaise: net,
  };
  return {
    ...state,
    remainingLots: 0,
    realizedNetPaise: add(state.realizedNetPaise, net),
    lastMarkPaise: quote.premiumPaise,
    nextOpenSec: quote.nowSec,
    lastObservedSec: quote.nowSec,
    exits: [...state.exits, fill],
  };
}
