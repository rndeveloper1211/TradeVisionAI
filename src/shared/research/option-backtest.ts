import { dayOpen, type Candle } from "../chart-strategies";
import {
  sessionDate,
  settleSetup,
  summarizeTrades,
  type BacktestTrade,
  type Coverage,
  type Settlement,
  type StrategyStats,
  type TradeLayer,
} from "./toolbar-backtest";
import type { BacktestRisk } from "./backtest-risk";

export type HistoricalContract = {
  symbol: string;
  expiry: string;
  strike: number;
  side: "CE" | "PE";
  lotSize: number;
  lotSource?: "NSE expiry bhavcopy";
  securityId?: string;
  expired: boolean;
};
export type PremiumTrade = Settlement & {
  strategy: string;
  confirmed: number;
  side: 1 | -1;
  optionSide: "CE" | "PE";
  spotPrice?: number;
  contract?: HistoricalContract;
  entry?: number;
  stop?: number;
  target?: number;
  entryTime?: number;
  entryCandle?: Candle;
  outcomeCandle?: Candle;
  quantity?: number;
  riskInr?: number;
  netInr?: number;
  reason?: string;
};
export type PremiumStats = StrategyStats & { netInr: number | null };
export type PremiumCoverage = Coverage & {
  signals: number;
  unavailable: number;
  ambiguous: number;
};
export type PremiumBacktestResult = {
  source: "INDstocks historical option candles";
  risk: BacktestRisk;
  trades: PremiumTrade[];
  stats: PremiumStats[];
  coverage: PremiumCoverage[];
  issue?: string;
};
export const premiumCutoff = (
  s: Pick<BacktestTrade, "confirmed" | "strategy">,
) =>
  dayOpen(s.confirmed - 1) +
  (s.strategy === "Morning Scalp" ? 105 * 60 : 22500);
export const premiumBase = (s: BacktestTrade): PremiumTrade => ({
  strategy: s.strategy,
  confirmed: s.confirmed,
  side: s.side,
  optionSide: s.side === 1 ? "CE" : "PE",
  spotPrice: s.signalSpot,
  outcome: "unavailable",
});
const paise = (value: number) => Math.round(value * 100);
const rupees = (value: number) => value / 100;

// Long CE for bullish spot, long PE for bearish spot. Enter at the first
// option minute OPEN after spot confirmation, never the signal candle close.
export function replayPremiumTrade(
  signal: BacktestTrade,
  contract: HistoricalContract,
  candles: readonly Candle[],
  risk: BacktestRisk,
): PremiumTrade {
  const base = { ...premiumBase(signal), contract };
  const cutoff = premiumCutoff(signal);
  if (signal.confirmed >= cutoff)
    return { ...base, outcome: "no-entry", reason: "After strategy cutoff" };
  if (
    contract.side !== base.optionSide ||
    contract.expiry < sessionDate(signal.confirmed - 1)
  )
    return { ...base, reason: "Wrong contract identity" };
  const relevant = candles.filter(
    (b) => b.time >= signal.confirmed && b.time < cutoff,
  );
  const first = relevant.find((b) => b.time === signal.confirmed);
  if (!first) return { ...base, reason: "Missing entry premium candle" };
  // Keep option arithmetic in integer paise. Reject values that do not
  // represent valid premium prices, instead of rounding corrupt OHLC.
  const validPrice = (n: number) =>
    Number.isFinite(n) &&
    n > 0 &&
    Number.isSafeInteger(paise(n)) &&
    Math.abs(n * 100 - paise(n)) < 1e-5;
  if (
    relevant.some(
      (b) =>
        ![b.open, b.high, b.low, b.close].every(validPrice) ||
        b.high < Math.max(b.open, b.close) ||
        b.low > Math.min(b.open, b.close),
    )
  )
    return { ...base, reason: "Invalid premium OHLC or precision" };
  const slip = paise(risk.slippagePerSide);
  const entry = paise(first.open) + slip;
  const distance = paise(risk.premiumStopPoints);
  const stop = entry - distance;
  const target = entry + Math.round(distance * risk.rewardRisk);
  if (stop <= 0 || target <= entry)
    return {
      ...base,
      outcome: "no-entry",
      reason: "Configured premium SL/target is outside valid prices",
    };
  const quantity = risk.lots * contract.lotSize;
  if (
    !Number.isSafeInteger(quantity) ||
    quantity <= 0 ||
    !Number.isSafeInteger(target * quantity)
  )
    return { ...base, reason: "Invalid contract lot size or risk amount" };
  const prices = relevant.map((b) => ({
    ...b,
    open: paise(b.open),
    high: paise(b.high),
    low: paise(b.low),
    close: paise(b.close),
  }));
  // Never allow duplicate/off-grid rows into the settlement lookup.
  if (
    new Set(prices.map((b) => b.time)).size !== prices.length ||
    prices.some(
      (b) => !Number.isSafeInteger(b.time) || (b.time - signal.confirmed) % 60,
    )
  )
    return { ...base, reason: "Duplicate or off-grid premium candle" };
  const result = settleSetup(
    { ...signal, side: 1, entry, stop, target },
    prices,
    60,
    cutoff,
  );
  const exit =
    result.exit === undefined ? undefined : Math.max(0, result.exit - slip);
  return {
    ...base,
    outcome: result.outcome,
    barTime: result.barTime,
    entryTime: signal.confirmed,
    entryCandle: first,
    outcomeCandle: relevant.find((bar) => bar.time === result.barTime),
    entry: rupees(entry),
    stop: rupees(stop),
    target: rupees(target),
    quantity,
    riskInr: rupees(distance * quantity),
    ...(exit === undefined
      ? {}
      : {
          exit: rupees(exit),
          points: rupees(exit - entry),
          netInr: rupees((exit - entry) * quantity - paise(risk.roundTripFee)),
        }),
    ...(result.outcome === "unavailable"
      ? { reason: "Missing premium candle before outcome" }
      : {}),
  };
}
export function premiumReport(
  spotCoverage: readonly Coverage[],
  trades: PremiumTrade[],
  layers: readonly TradeLayer[],
  risk: BacktestRisk,
  issue?: string,
): PremiumBacktestResult {
  const coverage = spotCoverage.map((day): PremiumCoverage => {
    const rows = trades.filter(
      (t) => sessionDate(t.confirmed - 1) === day.date,
    );
    const unavailable = rows.filter(
      (t) => t.outcome === "unavailable" || t.outcome === "active",
    ).length;
    return {
      ...day,
      status:
        day.status === "verified" && unavailable ? "incomplete" : day.status,
      signals: rows.length,
      unavailable,
      ambiguous: rows.filter((t) => t.outcome === "ambiguous").length,
    };
  });
  const stats = summarizeTrades(trades, layers).map((s): PremiumStats => {
    const rows = trades.filter(
      (t) => t.strategy === s.strategy && t.netInr !== undefined,
    );
    // Win rate in option mode uses net INR after configured round-trip fees.
    const wins = rows.filter((t) => t.netInr! > 0).length;
    const losses = rows.filter((t) => t.netInr! < 0).length;
    return {
      ...s,
      wins,
      losses,
      breakeven: rows.length - wins - losses,
      winRate: rows.length ? (wins / rows.length) * 100 : null,
      netInr: rows.length
        ? Math.round(rows.reduce((sum, t) => sum + t.netInr!, 0) * 100) / 100
        : null,
    };
  });
  return {
    source: "INDstocks historical option candles",
    risk,
    coverage,
    trades,
    stats,
    ...(issue ? { issue } : {}),
  };
}
