import {
  marketRequest,
  MarketConnectionError,
  locallyLimited,
  historyResponse,
  historyBars,
} from "../src/main/browser/indstocks";
import {
  catalog,
  CatalogError,
  expiryResponse,
  failureReason,
  expiredExpiryWindows,
} from "../src/main/indices/historical-options";
import { loadNiftyLots, archivePath } from "../src/main/indices/nse-lots";
import { underlying } from "../src/main/indices/chain";
import { indices, prefix } from "../src/shared/indices";
import { sessionDate, dateOpen } from "../src/shared/research/toolbar-backtest";
import type { HistoricalContract } from "../src/shared/research/option-backtest";
import type { Candle } from "../src/shared/chart-strategies";
import { z } from "zod";

// Preserve the signed bytes. Only undo paste formatting for a single compact JWT.
export function pastedToken(value: string) {
  const raw = value.trim();
  const compact = raw.replace(/\s+/g, "");
  if (/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(compact))
    return compact;
  return raw;
}

// Diagnostic hint only, after a broker rejection. Never authenticate from JWT claims.
function rejectedTokenHint(token: string) {
  const parts = token.split(".");
  if (parts.length !== 3 || !token.startsWith("eyJ")) return "";
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(parts[1]!, "base64url").toString("utf8"),
    );
    const claim = z
      .object({ exp: z.number().int().positive() })
      .safeParse(payload);
    if (claim.success && claim.data.exp <= Math.floor(Date.now() / 1000))
      return " The token's unverified expiry timestamp has passed. Generate a new dashboard token.";
  } catch {
    // Do not include parser errors or token fragments in reports.
  }
  return "";
}

function audit(label: string, endpoint: string, query: string) {
  return {
    label,
    endpoint,
    query,
    status: "NOT TESTED",
    http: 0,
    ms: 0,
    records: null as number | null,
    valid: null as number | null,
    missing: null as number | null,
    reason: "",
    detail: "",
  };
}
const current = "instruments/expiries",
  expired = "instruments/expired/expiries";
const common = { underlying: "NIFTY", segment: "DERIVATIVE" };
export class Broker {
  rows: ReturnType<typeof audit>[] = [];
  ids = new Map<string, string>();
  chains = new Map<string, HistoricalContract[]>();
  candles = new Map<string, Candle[]>();
  private candleFailures = new WeakMap<Candle[], string>();
  failureFor(bars: Candle[]) {
    return this.candleFailures.get(bars);
  }
  old: string[] = [];
  live: string[] = [];
  verified = false;
  halted = false;
  constructor(private token: string) {}
  clear() {
    this.token = "";
    this.candles.clear();
    this.chains.clear();
  }
  async get(
    label: string,
    path: string,
    query: Record<string, string>,
    decode: (data: unknown, row: ReturnType<typeof audit>) => void,
  ) {
    const url = new URL(
      "https://api.indstocks.com" +
        (path === "profile" ? "/user/profile" : "/market/" + path),
    );
    url.search = new URLSearchParams(query).toString();
    const row = audit(label, url.pathname, url.search);
    this.rows.push(row);
    if (!this.token || this.halted) {
      row.reason =
        this.halted && this.token
          ? "Blocked by an earlier failed check or throttling"
          : "No authenticated input";
      return;
    }
    const start = performance.now();
    row.status = "FAIL";
    try {
      const response = await marketRequest(fetch, url, this.token);
      if (locallyLimited(response)) {
        row.reason = "Local rate limit";
        this.halted = true;
        return;
      }
      row.http = response.status;
      const raw: unknown =
        path === "instruments" && response.ok
          ? await response.text()
          : await response.json().catch(() => null);
      const envelope = raw as {
        success?: boolean;
        status?: string;
        error_type?: string;
      } | null;
      if (
        !response.ok ||
        envelope?.success === false ||
        envelope?.status === "error"
      ) {
        row.reason = failureReason(row.http, raw);
        if (path === "profile" && envelope?.error_type === "TokenException")
          row.reason +=
            rejectedTokenHint(this.token) ||
            " Use the latest dashboard access token without a Bearer prefix.";
        if (
          row.http === 429 ||
          envelope?.error_type === "TokenException" ||
          path === "profile"
        )
          this.halted = true;
        return;
      }
      decode(raw, row);
      row.status = row.reason ? "FAIL" : "PASS";
    } catch (error) {
      row.reason = row.http
        ? "Invalid response or identity"
        : error instanceof MarketConnectionError
          ? error.message
          : "Local request failed before HTTP response";
    } finally {
      row.ms = Math.round(performance.now() - start);
    }
  }
  async authenticate() {
    await this.get("Profile", "profile", {}, (data, r) => {
      z.object({
        status: z.literal("success"),
        data: z.object({ user_id: z.string().min(1) }),
      }).parse(data);
      this.verified = true;
      r.records = 1;
    });
    if (!this.verified && this.token) this.halted = true;
    await this.get(
      "Index master",
      "instruments",
      { source: "index" },
      (raw, r) => {
        if (typeof raw !== "string") throw Error();
        r.records = raw
          .split(/\r?\n/)
          .filter((line) => /^"?(NSE|BSE)"?,/.test(line)).length;
        for (const index of indices) {
          try {
            this.ids.set(index, prefix(index) + "_" + underlying(raw, index));
          } catch {
            r.reason += "Missing unique ID for " + index + ". ";
          }
        }
        r.detail = [...this.ids]
          .map(([name, key]) => name + " " + key)
          .join(", ");
      },
    );
  }
  async read(
    label: string,
    key: string,
    open: number,
    isOld = false,
    minutes = 1,
  ) {
    const cache = [key, open, minutes, isOld].join("/");
    const prior = this.candles.get(cache);
    if (prior) return prior;
    const path = "historical/" + (isOld ? "expired/" : "") + minutes + "minute";
    let bars: Candle[] = [];
    if (!key) {
      this.rows.push({
        ...audit(label, "/market/" + path, ""),
        reason: "No verified identifier",
      });
      return bars;
    }
    await this.get(
      label,
      path,
      {
        [isOld ? "trading-symbols" : "scrip-codes"]: key,
        ...(isOld ? { segment: "NFO" } : {}),
        start_time: String(open * 1000),
        end_time: String((open + 22500) * 1000),
      },
      (raw, r) => {
        const series = historyResponse.parse(raw).data[key];
        r.records =
          z
            .object({ candles: z.array(z.unknown()).nullable() })
            .optional()
            .parse(series)?.candles?.length ?? 0;
        bars = (historyBars(series, open + 22500, minutes * 60) ?? []).filter(
          (b) => b.time >= open,
        );
        r.valid = bars.length;
        r.missing = 375 / minutes - bars.length;
        if (!bars.length)
          r.reason = series ? "No usable bars" : "Instrument omitted";
        else if (r.missing) r.reason = "Incomplete session";
      },
    );
    const attempt = this.rows.at(-1);
    if (!bars.length && attempt?.reason)
      this.candleFailures.set(bars, attempt.reason);
    this.candles.set(cache, bars);
    return bars;
  }
  async dates(from: string, to: string, today: string) {
    const dates: string[] = [];
    for (const w of expiredExpiryWindows(from, to, today)) {
      let success = false;
      await this.get(
        "Expired expiries",
        expired,
        { ...common, ...w },
        (raw, r) => {
          const values = expiryResponse.parse(raw).data;
          if (values.some((d) => d < w.expiry_from || d > w.expiry_to))
            throw Error();
          dates.push(...values);
          r.records = values.length;
          success = true;
          r.detail = values.join(" ");
        },
      );
      if (!success) return false;
    }
    this.old = [...new Set([...this.old, ...dates])].sort();
    return true;
  }
  async chain(expiry: string, isOld: boolean) {
    const cached = this.chains.get(expiry);
    if (cached) return cached;
    let rows: HistoricalContract[] = [];
    const first = this.rows.length;
    let active: ReturnType<typeof audit> | undefined;
    try {
      rows = await catalog(
        async (path, q) => {
          let data: unknown;
          await this.get(
            path.endsWith("expired/search")
              ? "Expired search"
              : isOld
                ? "Expired contracts"
                : "Current contracts",
            path,
            q,
            (raw, r) => {
              active = r;
              data = raw;
              const list = (raw as { data: unknown }).data;
              r.records = Array.isArray(list)
                ? list.length
                : z.object({ instruments: z.array(z.unknown()) }).parse(list)
                    .instruments.length;
            },
          );
          if (data === undefined) throw Error("No successful response");
          return data;
        },
        "NIFTY 50",
        expiry,
        isOld,
        (reason) => {
          const rejected = active!;
          rejected.status = "FAIL";
          rejected.reason = reason;
        },
        async (date) => {
          const r = audit(
            "NSE historical lot metadata",
            "https://nsearchives.nseindia.com" + archivePath(date),
            "",
          );
          this.rows.push(r);
          const start = performance.now();
          try {
            const result = await loadNiftyLots(
              date,
              (status) => (r.http = status),
            );
            r.records = result.rows;
            r.detail = result.lots.size + " NIFTY option lots for " + date;
            r.status = "PASS";
            return result;
          } catch {
            r.status = "FAIL";
            r.reason = "NSE archive unavailable or invalid";
            throw Error(r.reason);
          } finally {
            r.ms = Math.round(performance.now() - start);
          }
        },
      );
      if (active && rows.some((c) => c.lotSource))
        active.detail =
          rows.length + " verified contracts after exact NSE lot matching";
    } catch (error) {
      const r = active ?? this.rows.slice(first).at(-1);
      if (r?.status === "PASS") {
        r.status = "FAIL";
        r.reason =
          error instanceof CatalogError
            ? error.message
            : "Invalid, empty or incomplete option catalog";
      }
      rows = [];
    }
    this.chains.set(expiry, rows);
    return rows;
  }
  async probe(open: number, today: string) {
    await this.authenticate();
    for (const index of indices)
      await this.read(index, this.ids.get(index) ?? "", open, false, 5);
    await this.get("Current expiries", current, common, (raw, r) => {
      this.live = expiryResponse
        .parse(raw)
        .data.filter((d) => d >= today)
        .sort();
      r.records = this.live.length;
      r.detail = this.live.join(" ");
      if (!this.live.length) r.reason = "No upcoming expiries";
    });
    await this.dates(sessionDate(open), sessionDate(open), today);
    const spot = this.candles
      .get([this.ids.get("NIFTY 50"), open, 5, false].join("/"))
      ?.at(-1)?.close;
    for (const old of [false, true]) {
      const name = old ? "Expired" : "Current";
      const date = old ? this.old.at(-1) : this.live[0];
      const rows = date ? await this.chain(date, old) : [];
      if (!date)
        this.rows.push({
          ...audit(
            name + " contracts",
            old
              ? "/market/instruments/expired/contracts"
              : "/market/instruments/search",
            "",
          ),
          reason: "No verified expiry",
        });
      for (const side of ["CE", "PE"]) {
        const matching = rows
          .filter((t) => t.side === side)
          .sort((a, b) => a.strike - b.strike);
        const leg =
          spot && matching.length
            ? matching.reduce((a, b) =>
                Math.abs(a.strike - spot) < Math.abs(b.strike - spot) ? a : b,
              )
            : matching[Math.floor(matching.length / 2)];
        const key = leg ? (old ? leg.symbol : "NFO_" + leg.securityId) : "";
        await this.read(
          name + " premium " + side,
          key,
          old && date ? dateOpen(date) : open,
          old,
        );
        if (leg)
          this.rows.at(-1)!.detail = [
            leg.symbol,
            leg.expiry,
            leg.strike,
            leg.side,
            "lot",
            leg.lotSize,
          ].join(" ");
      }
    }
  }
}
