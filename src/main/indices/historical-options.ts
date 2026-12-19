import { z } from "zod";
import { dayOpen } from "../../shared/chart-strategies";
import { prefix, type Index, type Bar } from "../../shared/indices";
import {
  sessionDate,
  type BacktestReport,
  type BacktestTrade,
  type TradeLayer,
} from "../../shared/research/toolbar-backtest";
import type { BacktestRisk } from "../../shared/research/backtest-risk";
import {
  premiumBase,
  premiumCutoff,
  premiumReport,
  replayPremiumTrade,
  type HistoricalContract,
} from "../../shared/research/option-backtest";
import {
  historyBars,
  historyResponse,
  marketRequest,
} from "../browser/indstocks";

const underlying: Record<Index, string> = {
  "NIFTY 50": "NIFTY",
  "BANK NIFTY": "BANKNIFTY",
  FINNIFTY: "FINNIFTY",
  MIDCPNIFTY: "MIDCPNIFTY",
  SENSEX: "SENSEX",
  BANKEX: "BANKEX",
};
const expiryResponse = z.object({
  status: z.literal("success"),
  data: z.array(z.string().date()).max(500),
});
const contractSchema = z.object({
  trading_symbol: z.string().min(1).max(100),
  expiry: z.string().date(),
  strike_price: z.number().positive().finite().max(1e7),
  option_type: z.enum(["CE", "PE"]),
  lot_size: z.number().int().positive().max(100000),
  instrument_type: z.literal("OPTIDX").optional(),
  security_id: z
    .string()
    .regex(/^[1-9]\d{0,11}$/)
    .optional(),
});
const expiredResponse = z.object({
  status: z.literal("success"),
  data: z.array(contractSchema).max(4000),
});
const liveResponse = z.object({
  status: z.literal("success"),
  data: z.object({
    count: z.number().int().min(0).max(4000),
    page: z.number().int().positive(),
    page_size: z.number().int().positive(),
    instruments: z.array(contractSchema).max(100),
  }),
});
const months = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
];
export class HistoricalSessionChanged extends Error {}
class PremiumHistoryError extends Error {}

export function validateOptionContracts(
  raw: z.infer<typeof contractSchema>[],
  index: Index,
  expiry: string,
  expired: boolean,
): HistoricalContract[] {
  const symbols = new Set<string>(),
    ids = new Set<string>(),
    legs = new Set<string>();
  const dateCode =
    expiry.slice(2, 4) +
    months[Number(expiry.slice(5, 7)) - 1] +
    expiry.slice(8, 10);
  return raw.map((row) => {
    const label =
      underlying[index] + dateCode + row.strike_price + row.option_type;
    const leg = row.strike_price + row.option_type;
    // Use the broker-returned symbol, never an invented expired instrument ID.
    if (
      row.expiry !== expiry ||
      row.trading_symbol !== label ||
      symbols.has(row.trading_symbol) ||
      legs.has(leg) ||
      (!expired && (!row.security_id || ids.has(row.security_id)))
    )
      throw new PremiumHistoryError(
        "Invalid or duplicate historical option contract identity.",
      );
    symbols.add(row.trading_symbol);
    legs.add(leg);
    if (row.security_id) ids.add(row.security_id);
    return {
      symbol: row.trading_symbol,
      expiry,
      strike: row.strike_price,
      side: row.option_type,
      lotSize: row.lot_size,
      expired,
      ...(!expired ? { securityId: row.security_id } : {}),
    };
  });
}

export function chooseHistoricalContract(
  contracts: readonly HistoricalContract[],
  signal: BacktestTrade,
) {
  const spot = signal.signalSpot;
  if (spot === undefined || !Number.isFinite(spot) || spot <= 0) return;
  const side = signal.side === 1 ? "CE" : "PE";
  // Nearest strike from this specific expiry's catalog; no quote, today's
  // spot, or future premium is used. A missing chosen contract is not replaced.
  const eligible = contracts
    .filter((c) => c.side === side)
    .sort((a, b) => a.strike - b.strike);
  if (
    !eligible.length ||
    spot < eligible[0]!.strike ||
    spot > eligible.at(-1)!.strike
  )
    return;
  return eligible.reduce((a, b) =>
    Math.abs(b.strike - spot) <= Math.abs(a.strike - spot) ? b : a,
  );
}

// The provider limits expired expiry queries to one year. Bound discovery to
// the requested historical signals (+45 days to find their nearby expiry),
// not an arbitrarily distant present-day date. Overlap windows so even the
// final short tail includes a normal expiry cycle.
export function expiredExpiryWindows(
  first: string,
  last: string,
  today: string,
) {
  const day = 86400000;
  let from = Date.parse(first) - 45 * day;
  const end = Math.min(Date.parse(today), Date.parse(last) + 45 * day);
  const windows: { expiry_from: string; expiry_to: string }[] = [];
  for (;;) {
    const to = Math.min(from + 364 * day, end);
    windows.push({
      expiry_from: new Date(from).toISOString().slice(0, 10),
      expiry_to: new Date(to).toISOString().slice(0, 10),
    });
    if (to >= end) return windows;
    from = to - 45 * day;
  }
}

/** Run-scoped, GET-only provider. No token cache, order APIs or filesystem. */
export class HistoricalOptionService {
  private calls = 0;
  constructor(private request: typeof fetch = fetch) {}
  private async json(
    token: string,
    path: string,
    query: Record<string, string>,
    valid: () => boolean,
  ) {
    if (!valid())
      throw new HistoricalSessionChanged(
        "INDstocks session changed; retry the backtest.",
      );
    if (++this.calls > 1200)
      throw new PremiumHistoryError(
        "Premium history request budget reached; choose a shorter range.",
      );
    const url = new URL("https://api.indstocks.com/market/" + path);
    url.search = new URLSearchParams(query).toString();
    let r: Response;
    try {
      r = await marketRequest(this.request, url, token);
    } catch {
      throw new PremiumHistoryError(
        "INDstocks historical option request timed out or disconnected.",
      );
    }
    if (!valid())
      throw new HistoricalSessionChanged(
        "INDstocks session changed; retry the backtest.",
      );
    if (!r.ok)
      throw new PremiumHistoryError(
        r.status === 429
          ? "INDstocks rate limit reached. Retry later."
          : r.status === 401 || r.status === 403
            ? "INDstocks token or historical option permissions rejected."
            : "INDstocks historical option data unavailable (HTTP " +
              r.status +
              ").",
      );
    const data: unknown = await r.json().catch(() => undefined);
    if (!valid())
      throw new HistoricalSessionChanged(
        "INDstocks session changed; retry the backtest.",
      );
    return data;
  }
  async run(
    token: string,
    index: Index,
    spot: BacktestReport,
    risk: BacktestRisk,
    layers: TradeLayer[],
    now: number,
    valid = () => true,
  ) {
    const trades = spot.trades.map(premiumBase);
    const finish = (issue?: string) =>
      premiumReport(
        spot.coverage,
        trades.map((t) =>
          t.outcome === "unavailable" && !t.reason
            ? { ...t, reason: issue ?? "Premium history unavailable" }
            : t,
        ),
        layers,
        risk,
        issue,
      );
    const actionable = spot.trades
      .map((signal, i) => ({ signal, i }))
      .filter(({ signal, i }) => {
        if (signal.confirmed >= premiumCutoff(signal)) {
          trades[i] = {
            ...trades[i]!,
            outcome: "no-entry",
            reason: "After strategy cutoff",
          };
          return false;
        }
        if (
          !Number.isFinite(signal.signalSpot) ||
          !signal.signalSpot ||
          signal.signalSpot <= 0
        ) {
          trades[i] = {
            ...trades[i]!,
            reason: "Missing confirmed index close",
          };
          return false;
        }
        return true;
      });
    if (!actionable.length) return finish();
    if (!token)
      return finish(
        "Connect INDstocks in Index Scanner to read historical option contracts.",
      );
    const today = sessionDate(now);
    const days = new Map<string, typeof actionable>();
    for (const row of actionable) {
      const day = sessionDate(row.signal.confirmed - 1);
      const group = days.get(day) ?? [];
      group.push(row);
      days.set(day, group);
    }
    const common = { underlying: underlying[index], segment: "DERIVATIVE" };
    const segment = prefix(index) === "NIDX" ? "NFO" : "BFO";
    const parsed = <T>(
      schema: z.ZodType<T>,
      data: unknown,
      error: string,
    ): T => {
      const result = schema.safeParse(data);
      if (!result.success) throw new PremiumHistoryError(error);
      return result.data;
    };
    const get = (path: string, query: Record<string, string>) =>
      this.json(token, path, query, valid);
    const catalogs = new Map<string, HistoricalContract[]>();
    try {
      const dates = [...days.keys()].sort();
      const old: string[] = [];
      for (const window of expiredExpiryWindows(
        dates[0]!,
        dates.at(-1)!,
        today,
      )) {
        const values = parsed(
          expiryResponse,
          await get("instruments/expired/expiries", { ...common, ...window }),
          "Invalid expired option expiry list.",
        ).data;
        if (values.some((d) => d < window.expiry_from || d > window.expiry_to))
          throw new PremiumHistoryError(
            "Expired option expiry outside requested window.",
          );
        old.push(...values);
      }
      const expired = [...new Set(old)].sort();
      let upcoming: string[] | undefined;
      for (const [day, signals] of [...days].sort(([a], [b]) =>
        a.localeCompare(b),
      )) {
        let expiry = expired.find((d) => d >= day);
        const isExpired = !!expiry;
        if (!expiry && Date.parse(today) - Date.parse(day) <= 45 * 86400000) {
          upcoming ??= parsed(
            expiryResponse,
            await get("instruments/expiries", common),
            "Invalid current option expiry list.",
          )
            .data.filter((d) => d >= today)
            .sort();
          expiry = upcoming.find((d) => d >= day);
        }
        // An unexpectedly distant expiry may indicate missing historical
        // discovery. Do not substitute a modern contract for an old signal.
        if (!expiry || Date.parse(expiry) - Date.parse(day) > 45 * 86400000) {
          for (const { i } of signals)
            trades[i] = {
              ...trades[i]!,
              reason: "No verified nearby expiry for signal date",
            };
          continue;
        }
        let contracts = catalogs.get(expiry);
        if (!contracts) {
          let rows: z.infer<typeof contractSchema>[];
          if (isExpired) {
            rows = parsed(
              expiredResponse,
              await get("instruments/expired/contracts", {
                ...common,
                expiry,
                instrument_type: "OPTIDX",
              }),
              "Invalid expired contract catalog.",
            ).data;
          } else {
            rows = [];
            let count: number | undefined;
            for (let page = 1; page <= 40; page++) {
              const data = parsed(
                liveResponse,
                await get("instruments/search", {
                  ...common,
                  expiry,
                  instrument_type: "OPTIDX",
                  page: String(page),
                  page_size: "100",
                }),
                "Invalid current contract catalog.",
              ).data;
              if (
                data.page !== page ||
                data.page_size !== 100 ||
                (count !== undefined && count !== data.count)
              )
                throw new PremiumHistoryError(
                  "Current option catalog changed while paging.",
                );
              count = data.count;
              rows.push(...data.instruments);
              if (rows.length === count) break;
              if (!data.instruments.length || rows.length > count)
                throw new PremiumHistoryError(
                  "Incomplete current option catalog.",
                );
            }
            if (rows.length !== count)
              throw new PremiumHistoryError(
                "Incomplete current option catalog.",
              );
          }
          contracts = validateOptionContracts(rows, index, expiry, isExpired);
          catalogs.set(expiry, contracts);
        }
        const groups = new Map<
          string,
          { contract: HistoricalContract; rows: typeof signals }
        >();
        for (const row of signals) {
          const contract = chooseHistoricalContract(contracts, row.signal);
          if (!contract) {
            trades[row.i] = {
              ...trades[row.i]!,
              reason: "ATM contract unavailable in verified expiry catalog",
            };
            continue;
          }
          const key = isExpired
            ? contract.symbol
            : segment + "_" + contract.securityId;
          const group = groups.get(key) ?? { contract, rows: [] };
          group.rows.push(row);
          groups.set(key, group);
          trades[row.i] = { ...trades[row.i]!, contract };
        }
        const keys = [...groups.keys()];
        const batchSize = isExpired ? 50 : 5;
        const open = dayOpen(signals[0]!.signal.confirmed - 1),
          end = open + 22500;
        if (end > now - 2) continue;
        for (let i = 0; i < keys.length; i += batchSize) {
          const batch = keys.slice(i, i + batchSize);
          const response = parsed(
            historyResponse,
            await get(
              isExpired ? "historical/expired/1minute" : "historical/1minute",
              {
                [isExpired ? "trading-symbols" : "scrip-codes"]:
                  batch.join(","),
                start_time: String(open * 1000),
                end_time: String(end * 1000),
                ...(isExpired ? { segment } : {}),
              },
            ),
            "Invalid historical premium candle response.",
          );
          for (const key of batch) {
            const group = groups.get(key)!;
            const candles: Bar[] = (
              historyBars(response.data[key], end) ?? []
            ).filter((b) => b.time >= open && b.time < end);
            for (const { signal, i } of group.rows)
              trades[i] = replayPremiumTrade(
                signal,
                group.contract,
                candles,
                risk,
              );
          }
        }
      }
      if (!valid())
        throw new HistoricalSessionChanged(
          "INDstocks session changed; retry the backtest.",
        );
      return finish();
    } catch (error) {
      if (error instanceof HistoricalSessionChanged || !valid())
        throw new HistoricalSessionChanged(
          "INDstocks session changed; retry the backtest.",
        );
      const issue =
        error instanceof PremiumHistoryError
          ? error.message
          : "Historical option data could not be verified.";
      return finish(issue);
    }
  }
}
