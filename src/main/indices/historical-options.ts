import { z } from "zod";
import { loadNiftyLots, type LotLoader } from "./nse-lots";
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
  locallyLimited,
  session,
  historyResponse,
  marketRequest,
  MarketConnectionError,
} from "../browser/indstocks";

const underlying: Record<Index, string> = {
  "NIFTY 50": "NIFTY",
  "BANK NIFTY": "BANKNIFTY",
  FINNIFTY: "FINNIFTY",
  MIDCPNIFTY: "MIDCPNIFTY",
  SENSEX: "SENSEX",
  BANKEX: "BANKEX",
};
export const expiryResponse = z.object({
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
// INDstocks can omit every expired lot size. Validate identifiers first and
// use only the exact expiry, strike and side in the NSE expiry-day contract file.
type ChainRow = z.infer<typeof chainRow>;
const chainRow = contractSchema.partial({ lot_size: true });
type Excluded = Pick<HistoricalContract, "strike" | "side">;
type Chain = HistoricalContract[] & { excluded?: Excluded[] };
async function settleCatalog(
  rows: ChainRow[],
  index: Index,
  expiry: string,
  expired: boolean,
  loader: LotLoader,
): Promise<Chain> {
  if (!rows.length) throw new CatalogError("Empty contract catalog.");
  const missing = rows.some((r) => r.lot_size === undefined);
  if (!missing || !expired || index !== "NIFTY 50") {
    const strict = z.array(contractSchema).safeParse(rows);
    if (!strict.success)
      throw new CatalogError(catalogIssues(strict.error, { data: rows }));
    return validateOptionContracts(strict.data, index, expiry, expired);
  }
  const { lots } = await loader(expiry).catch(() => {
    throw new PremiumHistoryError(
      "NSE expiry-day lot metadata unavailable for " + expiry + ".",
    );
  });
  const excluded: Excluded[] = [];
  const matched: z.infer<typeof contractSchema>[] = [];
  const recovered = new Set<string>();
  for (const row of rows) {
    if (row.expiry !== expiry)
      throw new CatalogError("Expired option expiry mismatch.");
    const lot = lots.get(row.strike_price + row.option_type);
    if (lot === undefined) {
      excluded.push({ strike: row.strike_price, side: row.option_type });
      continue;
    }
    if (row.lot_size !== undefined && row.lot_size !== lot)
      throw new CatalogError("Conflicting historical lot sizes.");
    if (row.lot_size === undefined) recovered.add(row.trading_symbol);
    matched.push(contractSchema.parse({ ...row, lot_size: lot }));
  }
  if (!matched.length) throw new CatalogError("No exact NSE lot matches.");
  const contracts = validateOptionContracts(matched, index, expiry, true);
  for (const c of contracts)
    if (recovered.has(c.symbol)) c.lotSource = "NSE expiry bhavcopy";
  return Object.assign(contracts, { excluded });
}

const expiredResponse = z.object({
  status: z.literal("success"),
  data: z.array(chainRow).max(4000),
});
const liveResponse = z.object({
  status: z.literal("success"),
  data: z.object({
    count: z.number().int().min(0).max(4000),
    page: z.number().int().positive(),
    page_size: z.number().int().positive(),
    instruments: z.array(chainRow).max(100),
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
      throw new CatalogError(
        "Invalid or duplicate historical option contract identity. " +
          (row.expiry !== expiry
            ? "Expiry mismatch"
            : row.trading_symbol !== label
              ? "Symbol mismatch"
              : symbols.has(row.trading_symbol)
                ? "Duplicate symbol"
                : legs.has(leg)
                  ? "Duplicate strike and side"
                  : "Missing or duplicate ID") +
          " · " +
          contractExample(row),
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
  contracts: readonly HistoricalContract[] & { excluded?: readonly Excluded[] },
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
  const selected = eligible.reduce((a, b) =>
    Math.abs(b.strike - spot) <= Math.abs(a.strike - spot) ? b : a,
  );
  // A missing lot on the actual ATM leg must never shift entry to its neighbor.
  if (
    contracts.excluded?.some(
      (c) =>
        c.side === side &&
        (Math.abs(c.strike - spot) < Math.abs(selected.strike - spot) ||
          (Math.abs(c.strike - spot) === Math.abs(selected.strike - spot) &&
            c.strike >= selected.strike)),
    )
  )
    return;
  return selected;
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

export function failureReason(status: number, body: unknown) {
  const { error_type, message, debug_info } =
    z
      .object({
        error_type: z.string().optional(),
        message: z.string().optional(),
        debug_info: z.string().optional(),
      })
      .safeParse(body).data ?? {};
  // Never forward arbitrary upstream text (including reflected credentials).
  const hint = [message, debug_info].join(" ");
  if (status === 429) return "Rate limit reached. Retry after cooldown.";
  if (/token (?:has |is )?expired|expired (?:access )?token/i.test(hint))
    return "Expired token. Reconnect with a fresh token.";
  if (/revoked/i.test(hint)) return "Revoked credential. Reconnect.";
  if (/invalid (?:access )?token|token (?:is )?invalid/i.test(hint))
    return "Invalid token. Check the raw access token.";
  if (error_type === "TokenException")
    return "TokenException. Invalid, expired or revoked token. Reconnect.";
  if (
    error_type === "UserException" ||
    /permission denied|not onboarded|not activated|insufficient permissions/i.test(
      hint,
    )
  )
    return "Account access restricted. Check segment activation with INDmoney.";
  if (error_type === "InputException" || status === 400 || status === 422)
    return /invalid scrip codes/i.test(hint)
      ? "Invalid scrip codes. Check segment and instrument ID."
      : "Request rejected. Check parameters, dates and identifiers.";
  if (status === 404 || status === 405 || error_type === "NotFoundException")
    return "Endpoint or resource unavailable. Check path and instrument support.";
  if (status === 401 || status === 403)
    return "Rejection reason unknown. Test profile and endpoint separately.";
  return "Provider error. Retry or contact INDstocks with endpoint and status.";
}
type Health = import("../../shared/schemas/ipc").PremiumDiagnostics;
type Get = (path: string, query: Record<string, string>) => Promise<unknown>;
const parsed = <T>(schema: z.ZodType<T>, data: unknown, error: string): T => {
  const result = schema.safeParse(data);
  if (!result.success) throw new PremiumHistoryError(error);
  return result.data;
};
// Expose only schema field names, safe instrument examples and counts. Never
// include raw validation errors, which can contain reflected request data.
export class CatalogError extends PremiumHistoryError {}
function catalogIssues(error: z.ZodError, input: unknown) {
  const fields = new Map<string, number>();
  for (const issue of error.issues) {
    const field = issue.path.at(-1);
    const name =
      typeof field === "string" && Object.hasOwn(contractSchema.shape, field)
        ? field
        : "envelope";
    const key = name + " " + issue.code;
    fields.set(key, (fields.get(key) ?? 0) + 1);
  }
  const raw = (input as { data?: unknown })?.data;
  const list = Array.isArray(raw)
    ? raw
    : (raw as { instruments?: unknown })?.instruments;
  const i = error.issues[0]?.path.find((n) => typeof n === "number");
  const sample =
    Array.isArray(list) && typeof i === "number" ? list[i] : undefined;
  const summary = [...fields]
    .map(([name, count]) => name + " x" + count)
    .join(", ");
  return summary + (sample ? " · " + contractExample(sample) : "");
}
function contractExample(row: Record<string, unknown>) {
  return Object.keys(contractSchema.shape)
    .map((field) => {
      const v = row[field];
      let value =
        v === undefined
          ? "missing"
          : v === null
            ? "null"
            : typeof v === "number"
              ? String(v)
              : typeof v;
      if (
        typeof v === "string" &&
        (/^(NIFTY|BANKNIFTY|FINNIFTY|MIDCPNIFTY|SENSEX|BANKEX)[A-Z0-9.]{5,26}(CE|PE|FUT)$/.test(
          v,
        ) ||
          /^(?:[0-9.-]{1,15}|CE|PE|OPTIDX|FUTIDX|OPTSTK|OPT|CALL|PUT)$/.test(v))
      )
        value = JSON.stringify(v);
      return field + "=" + value;
    })
    .join(" ");
}
export async function catalog(
  get: Get,
  index: Index,
  expiry: string,
  isExpired: boolean,
  onRejected?: (reason: string) => void,
  loader: LotLoader = loadNiftyLots,
) {
  const common = {
    underlying: underlying[index],
    segment: "DERIVATIVE",
    instrument_type: "OPTIDX",
  };
  let cached: ReturnType<LotLoader> | undefined;
  const validate = (rows: ChainRow[]) =>
    settleCatalog(
      rows,
      index,
      expiry,
      isExpired,
      (d) => (cached ??= loader(d)),
    );
  if (isExpired) {
    const response = await get("instruments/expired/contracts", {
      ...common,
      expiry,
    });
    // Never switch routes on a rejected request, a timeout or an error envelope.
    const envelope = z
      .object({
        status: z.literal("success"),
        data: z.array(z.unknown()).max(4000),
      })
      .safeParse(response);
    if (!envelope.success)
      throw new CatalogError("Invalid expired catalog envelope.");
    const parsed = expiredResponse.safeParse(response);
    try {
      if (!parsed.success)
        throw new CatalogError(catalogIssues(parsed.error, response));
      return await validate(parsed.data.data);
    } catch (e) {
      if (!(e instanceof CatalogError)) throw e;
      onRejected?.(e.message);
    }
  }
  // The provider also supports paginated expired search. Fetch this expiry
  // independently, with no modern IDs or cross-catalog mixing.
  const rows: ChainRow[] = [];
  let count: number | undefined;
  for (let page = 1; page <= 40; page++) {
    const raw = await get(
      isExpired ? "instruments/expired/search" : "instruments/search",
      {
        ...common,
        expiry,
        ...(isExpired ? { expiry_from: expiry, expiry_to: expiry } : {}),
        page: String(page),
        page_size: "100",
      },
    );
    const parsed = liveResponse.safeParse(raw);
    if (!parsed.success)
      throw new CatalogError(catalogIssues(parsed.error, raw));
    const data = parsed.data.data;
    if (
      data.page !== page ||
      data.page_size !== 100 ||
      (count !== undefined && count !== data.count)
    )
      throw new CatalogError("Option catalog changed while paging.");
    count = data.count;
    rows.push(...data.instruments);
    if (rows.length === count) break;
    if (!data.instruments.length || rows.length > count)
      throw new CatalogError("Incomplete option catalog.");
  }
  if (rows.length !== count)
    throw new CatalogError("Incomplete option catalog.");
  return validate(rows);
}
/** Run-scoped, GET-only provider. No token cache, order APIs or filesystem. */
export class HistoricalOptionService {
  private calls = 0;
  private status = "";
  constructor(
    private request: typeof fetch = fetch,
    private progress: (message: string) => void = () => {},
    private invalidate: () => void = () => {},
  ) {}
  async profile(token: string, valid: () => boolean, health: Health) {
    health.verified = false;
    const data = await this.json(token, "/user/profile", {}, valid);
    const result = z
      .object({
        status: z.literal("success"),
        data: z.object({
          user_id: z.string().min(1),
          is_nse_fno_onboarded: z.boolean().optional(),
          is_bse_fno_onboarded: z.boolean().optional(),
        }),
      })
      .safeParse(data);
    if (!result.success)
      throw new PremiumHistoryError(this.status + " Invalid profile response.");
    health.verified = true;
    const flags = result.data.data;
    const summary =
      this.status +
      " Verified. NSE F&O " +
      (flags.is_nse_fno_onboarded ?? "unknown") +
      ", BSE F&O " +
      (flags.is_bse_fno_onboarded ?? "unknown");
    health.checks.profile = summary;
    return summary;
  }
  async diagnose(
    token: string,
    valid: () => boolean,
    health: Health,
    now: number,
    resolveId: () => Promise<string>,
  ) {
    const get: Get = (path, query) => this.json(token, path, query, valid);
    const check = async <T>(
      key: keyof Health["checks"],
      fn: () => Promise<[T, string]>,
    ) => {
      if (!valid()) throw new HistoricalSessionChanged();
      this.status = "";
      try {
        const [value, detail] = await fn();
        health.checks[key] = this.status + " " + detail;
        return value;
      } catch (e) {
        health.checks[key] =
          e instanceof PremiumHistoryError
            ? (e.message.startsWith("/") ? "" : this.status + " ") + e.message
            : "Instrument lookup or connection failed.";
        return undefined;
      }
    };
    await check("profile", async () => {
      const summary = await this.profile(token, valid, health);
      return [true, summary.slice(this.status.length + 1)];
    });
    const today = sessionDate(now);
    let open = dayOpen(now);
    while (open + 22500 > now - 2 || session(open).weekend) open -= 86400;
    const read = async (key: string, start: number, expired = false) => {
      const raw = await get(
        expired ? "historical/expired/1minute" : "historical/1minute",
        {
          [expired ? "trading-symbols" : "scrip-codes"]: key,
          ...(expired ? { segment: "NFO" } : {}),
          start_time: String(start * 1000),
          end_time: String((start + 22500) * 1000),
        },
      );
      const parsed = historyResponse.safeParse(raw);
      const bars = parsed.success
        ? historyBars(parsed.data.data[key], start + 22500)?.filter(
            (b) => b.time >= start,
          )
        : undefined;
      if (!bars?.length)
        throw new PremiumHistoryError(
          "No valid 1m candles for " + key + " on " + sessionDate(start),
        );
      return bars;
    };
    const spot = await check<number>("index", async () => {
      const key = "NIDX_" + (await resolveId());
      const bars = await read(key, open);
      return [
        bars.at(-1)!.close,
        key + " " + sessionDate(open) + " · " + bars.length + " bars",
      ];
    });
    const common = { underlying: "NIFTY", segment: "DERIVATIVE" };
    for (const expired of [false, true]) {
      const expiry = await check<string>(
        expired ? "expiredExpiry" : "currentExpiry",
        async () => {
          const window = expiredExpiryWindows(today, today, today)[0]!;
          const raw = await get(
            expired ? "instruments/expired/expiries" : "instruments/expiries",
            expired ? { ...common, ...window } : common,
          );
          const list = expiryResponse.safeParse(raw);
          const date = list.success
            ? list.data.data
                .sort()
                .filter((d) =>
                  expired ? d < today && d >= window.expiry_from : d >= today,
                )
                .at(expired ? -1 : 0)
            : undefined;
          if (!date) throw new PremiumHistoryError("No valid matching expiry.");
          return [date, date];
        },
      );
      if (!expiry) continue;
      const leg = await check<HistoricalContract>(
        expired ? "expiredContracts" : "currentContracts",
        async () => {
          const rows = await catalog(get, "NIFTY 50", expiry, expired);
          const calls = rows
            .filter((c) => c.side === "CE")
            .sort((a, b) => a.strike - b.strike);
          if (!calls.length)
            throw new PremiumHistoryError("No calls in catalog.");
          const contract = spot
            ? calls.reduce((a, b) =>
                Math.abs(a.strike - spot) < Math.abs(b.strike - spot) ? a : b,
              )
            : calls[Math.floor(calls.length / 2)]!;
          return [
            contract,
            rows.length +
              " contracts · " +
              contract.symbol +
              " · lot " +
              contract.lotSize,
          ];
        },
      );
      if (!leg) continue;
      await check(expired ? "expiredCandles" : "currentCandles", async () => {
        const key = expired ? leg.symbol : "NFO_" + leg.securityId;
        const start = expired
          ? dayOpen(Date.parse(expiry) / 1000 + 36000)
          : open;
        const bars = await read(key, start, expired);
        return [
          true,
          key + " " + sessionDate(start) + " · " + bars.length + " bars",
        ];
      });
    }
  }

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
    const url = new URL(
      "https://api.indstocks.com" +
        (path.startsWith("/") ? path : "/market/" + path),
    );
    this.progress(
      (path.includes("historical")
        ? "Loading candles"
        : path.includes("profile")
          ? "Checking account"
          : "Discovering contracts") +
        " · " +
        this.calls +
        " · " +
        url.pathname,
    );
    url.search = new URLSearchParams(query).toString();
    let r: Response;
    try {
      r = await marketRequest(this.request, url, token);
    } catch (error) {
      throw new PremiumHistoryError(
        url.pathname +
          " " +
          (error instanceof MarketConnectionError
            ? error.message
            : "No HTTP response."),
      );
    }
    if (!valid())
      throw new HistoricalSessionChanged(
        "INDstocks session changed; retry the backtest.",
      );
    if (locallyLimited(r))
      throw new PremiumHistoryError(
        url.pathname + " local rate limit. Wait before retrying.",
      );
    this.status = url.pathname + " HTTP " + r.status;
    const data: unknown = await r.json().catch(() => undefined);
    const envelope = z
      .object({
        success: z.boolean().optional(),
        status: z.string().optional(),
        error_type: z.string().optional(),
      })
      .safeParse(data).data;
    if (!r.ok || envelope?.success === false || envelope?.status === "error") {
      const reason = failureReason(r.status, data);
      if (
        envelope?.error_type === "TokenException" ||
        reason.includes("token") ||
        reason.startsWith("Revoked")
      )
        this.invalidate();
      throw new PremiumHistoryError(this.status + " · " + reason);
    }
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
          contracts = await catalog(get, index, expiry, isExpired);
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
            if (!Object.hasOwn(response.data, key)) {
              for (const { i } of group.rows)
                trades[i] = {
                  ...trades[i]!,
                  reason: "Provider omitted premium series for " + key,
                };
              continue;
            }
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
