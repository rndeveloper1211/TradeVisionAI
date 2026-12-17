import { dayOpen, validateBars } from "../chart-strategies";
import { evaluate, modules } from "../research/engine";
import { minutes, parameters, type Settings } from "../research/config";
import {
  defaultMarketConfig,
  observeRegime,
  prepareMarketData,
} from "../market-intelligence";
import {
  compareRiskVariants,
  validatePremiumCandle,
  candleCloseSec,
} from "../risk";
import { add, nonblank, nonnegative, positive, sum } from "../risk/money";
import type {
  Candidate,
  ClosedSample,
  CostScenario,
  OptimizationDataset,
  ResearchSession,
  SessionResult,
} from "./types";

const SESSION_SEC = 22500;
export function validateDataset(dataset: OptimizationDataset): void {
  const p = dataset.provenance;
  nonblank(p.datasetId, "dataset ID");
  nonblank(p.source, "source");
  nonblank(p.licenseOrPermission, "permission");
  nonblank(dataset.instrumentId, "instrument");
  if (
    p.permittedForThisUse !== true ||
    !["HISTORICAL_PREMIUM", "SYNTHETIC_TEST"].includes(p.classification) ||
    typeof dataset.reliableSpotVolume !== "boolean" ||
    !dataset.sessions.length
  )
    throw new RangeError("unpermitted or invalid dataset");
  let prior = 0;
  for (const s of dataset.sessions) {
    positive(s.openSec, "session");
    if (
      s.openSec !== dayOpen(s.openSec) ||
      s.openSec <= prior ||
      [0, 6].includes(new Date(s.openSec * 1000).getUTCDay())
    )
      throw new RangeError("session calendar must be ordered IST weekdays");
    prior = s.openSec;
  }
}
export function validateCost(cost: CostScenario): void {
  nonblank(cost.id, "cost ID");
  nonnegative(cost.extraFeePaise, "extra fees");
  nonnegative(cost.extraSlipPaise, "extra slippage");
}
function completeSpot(s: ResearchSession, volume: boolean) {
  try {
    const rows = validateBars(
      s.spot.map((b) => ({ ...b, volume: volume ? b.volume : undefined })),
      s.openSec + SESSION_SEC,
      60,
    );
    return rows.length === 375 &&
      s.spot.length === 375 &&
      rows.every((b, i) => b.time === s.openSec + 60 * i) &&
      (!volume ||
        rows.every(
          (b) =>
            b.volume !== undefined &&
            Number.isFinite(b.volume) &&
            b.volume >= 0,
        ))
      ? rows
      : null;
  } catch {
    return null;
  }
}
/** Conservative minimum history by existing strategy; prior ATR requires n+1 bars.
 * A full available entry window can still include legitimate strategy warm-up. */
export function minimumWarmupBars(
  strategy: string,
  settings: Settings,
): number {
  let extra = 1;
  switch (strategy) {
    case "Intraday Momentum Breakout":
      extra = Math.max(settings.momentumSlow, settings.rangeLookback + 1);
      break;
    case "Big Bar + EMA 9/15":
      extra = settings.bigSlow + 1;
      break;
    case "Volatility Compression Breakout":
      extra =
        settings.bandPeriod + settings.bandHistory + settings.compressionBars;
      break;
    case "Liquidity Sweep + CHoCH":
    case "Opening Range Fake Breakout":
    case "SMC FVG + Order Block":
      extra = 2 * settings.pivot + 2;
      break;
    case "VWAP Trend Pullback":
      extra = settings.trendEma + 1;
      break;
    case "VWAP Mean Reversion":
      extra = 2 * settings.adxPeriod + 1;
      break;
  }
  return Math.max(settings.atr + 1, extra);
}
const precedingWeekday = (t: number) => {
  let p = t - 86400;
  while ([0, 6].includes(new Date(p * 1000).getUTCDay())) p -= 86400;
  return p;
};
/** One independent, fixed-lot, non-overlapping intraday reference simulator.
 * Does not substitute for portfolio capital/daily risk gates. */
export function evaluatePremiumSession(
  dataset: Pick<
    OptimizationDataset,
    "instrumentId" | "provenance" | "reliableSpotVolume"
  >,
  prefix: readonly ResearchSession[],
  candidate: Candidate,
  cost: CostScenario,
  startingCapitalPaise: number,
): SessionResult {
  validateCost(cost);
  positive(startingCapitalPaise, "starting capital");
  const settings = parameters.parse(candidate.settings);
  if (!modules.some((m) => m.name === candidate.strategy))
    throw new RangeError("strategy");
  validateDataset({ ...dataset, sessions: prefix });
  const current = prefix.at(-1)!;
  const trades: ClosedSample[] = [];
  let signals = 0,
    skippedOverlap = 0;
  const fail = (reason: string): SessionResult => ({
    openSec: current.openSec,
    status: "UNAVAILABLE",
    reasons: [reason],
    signals,
    skippedOverlap,
    trades: [],
    netPaise: null,
  });
  // Missing earlier sessions reset history; no partial session is silently stitched.
  const spot = [];
  let contiguousSessions = 0,
    lastSession = 0;
  for (const s of prefix) {
    if (lastSession !== precedingWeekday(s.openSec)) {
      spot.length = 0;
      contiguousSessions = 0;
    }
    lastSession = s.openSec;
    const rows = completeSpot(s, dataset.reliableSpotVolume);
    if (!rows) {
      if (s === current) return fail("INCOMPLETE_SPOT_SESSION");
      spot.length = 0;
      contiguousSessions = 0;
      continue;
    }
    spot.push(...rows);
    contiguousSessions++;
  }
  if (
    ["VWAP Trend Pullback", "VWAP Mean Reversion"].includes(
      candidate.strategy,
    ) &&
    !dataset.reliableSpotVolume
  )
    return fail("UNRELIABLE_SPOT_VOLUME");
  const lastEntryBar = Math.floor(minutes(settings.end) / settings.primary);
  const availableBars =
    (contiguousSessions - 1) * (375 / settings.primary) + lastEntryBar;
  if (availableBars < minimumWarmupBars(candidate.strategy, settings))
    return fail("INSUFFICIENT_INDICATOR_WARMUP");
  if (
    candidate.strategy === "PDH/PDL Breakout + Retest" &&
    contiguousSessions < 2
  )
    return fail("MISSING_COMPLETE_PRIOR_SESSION");
  if (
    ["VWAP Trend Pullback", "VWAP Mean Reversion"].includes(
      candidate.strategy,
    ) &&
    !current.spot.some(
      (b) =>
        b.time < current.openSec + minutes(settings.end) * 60 &&
        (b.volume ?? 0) > 0,
    )
  )
    return fail("UNRELIABLE_SPOT_VOLUME");
  const sessionEnd = current.openSec + SESSION_SEC;
  const references = evaluate(
    spot,
    sessionEnd,
    settings,
    [candidate.strategy],
    1,
    undefined,
    {
      instrumentId: dataset.instrumentId,
      reliableVolumeInstrumentId: dataset.reliableSpotVolume
        ? dataset.instrumentId
        : undefined,
    },
  )
    .signals.filter(
      (s) => s.confirmed > current.openSec && s.confirmed < sessionEnd,
    )
    .sort((a, b) => a.confirmed - b.confirmed);
  signals = references.length;
  const keys = new Set<string>();
  for (const m of current.mappings) {
    const key = m.confirmedSec + ":" + m.side;
    if (keys.has(key)) return fail("DUPLICATE_PREMIUM_MAPPING");
    keys.add(key);
  }
  let availableAt = current.openSec;
  const variant = {
    ...candidate.risk,
    management: {
      ...candidate.risk.management,
      roundTripFeesPaise: add(
        candidate.risk.management.roundTripFeesPaise,
        cost.extraFeePaise,
      ),
      slipPerUnitPerFillPaise: add(
        candidate.risk.management.slipPerUnitPerFillPaise,
        cost.extraSlipPaise,
      ),
    },
  };
  for (const signal of references) {
    // Observed close, not an assumed intrabar execution time, controls re-entry.
    if (signal.confirmed < availableAt) {
      skippedOverlap++;
      continue;
    }
    const m = current.mappings.find(
      (m) => m.confirmedSec === signal.confirmed && m.side === signal.side,
    );
    if (!m) return fail("MISSING_PREMIUM_MAPPING");
    if (
      m.instrumentId !== dataset.instrumentId ||
      m.optionSide !== (signal.side === 1 ? "CE" : "PE") ||
      !Number.isSafeInteger(m.knownSec) ||
      m.knownSec <= 0 ||
      m.knownSec > signal.confirmed ||
      !Number.isSafeInteger(m.expirySec) ||
      m.expirySec < sessionEnd ||
      !m.contractId.trim() ||
      !Number.isSafeInteger(m.unitsPerLot) ||
      m.unitsPerLot <= 0
    )
      return fail("INVALID_OR_FUTURE_PREMIUM_MAPPING");
    // Restrict tape to the current session and completed observations. Independent
    // fixed-lot replay must not hold overnight or inspect other contract quotes.
    const candles = m.candles.filter(
      (b) => b.openSec >= current.openSec && b.openSec < sessionEnd,
    );
    try {
      let last = 0;
      for (const b of candles) {
        validatePremiumCandle(b, m.contractId);
        if (
          b.durationSec !== 60 ||
          b.openSec < last ||
          (b.openSec - current.openSec) % 60 !== 0 ||
          candleCloseSec(b) > sessionEnd
        )
          throw new RangeError("premium candle order/time");
        last = candleCloseSec(b);
      }
      const result = compareRiskVariants({
        dataset: dataset.provenance,
        startingCapitalPaise,
        variants: [variant],
        opportunities: [
          {
            id: signal.confirmed + ":" + signal.side,
            contractId: m.contractId,
            signalCloseSec: signal.confirmed,
            unitsPerLot: m.unitsPerLot,
            exitBySec: sessionEnd,
            candles,
          },
        ],
      }).variants[0]!.outcomes[0]!;
      if (result.status !== "CLOSED") return fail("PREMIUM_" + result.status);
      const close = result.trade.exits.at(-1)!;
      availableAt = close.observedSec;
      const config = {
        ...defaultMarketConfig,
        primaryMinutes: settings.primary,
        lowerMinutes: settings.confirmation,
        higherMinutes: settings.higher,
      };
      const regime = observeRegime(
        prepareMarketData(
          {
            kind: "SPOT_INDEX",
            instrumentId: dataset.instrumentId,
            baseMinutes: 1,
            candles: spot,
            volumeReliability: dataset.reliableSpotVolume
              ? "RELIABLE_SAME_INSTRUMENT"
              : "UNAVAILABLE",
          },
          signal.confirmed,
          config,
        ),
        config,
      ).raw.regime;
      trades.push({
        signalSec: signal.confirmed,
        closedObservedSec: close.observedSec,
        contractId: m.contractId,
        regime,
        netPaise: result.trade.realizedNetPaise,
        ambiguousBars: result.trade.ambiguousBars,
      });
    } catch (e) {
      if (!(e instanceof RangeError)) throw e;
      return fail("INVALID_PREMIUM_DATA");
    }
  }
  return {
    openSec: current.openSec,
    status: "COMPLETE",
    reasons: [],
    signals,
    skippedOverlap,
    trades,
    netPaise: sum(trades.map((t) => t.netPaise)),
  };
}
