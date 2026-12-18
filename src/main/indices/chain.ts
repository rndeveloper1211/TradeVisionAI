import { z } from "zod";
import {
  indices,
  prefix,
  type Index,
  type Bar,
  type IndexMasterRow,
} from "../../shared/indices";
import { dateIST } from "../../shared/premium";
import {
  pickStrike,
  type Chain,
  type Strike,
  type Leg,
  type ChainView,
  type chainRequest,
} from "../../shared/chain";
import { marketRequest, session } from "../browser/indstocks";
import type { HistoryFeed } from "./feed";

const symbols: Record<Index, string> = {
  "NIFTY 50": "NIFTY",
  "BANK NIFTY": "BANKNIFTY",
  FINNIFTY: "FINNIFTY",
  MIDCPNIFTY: "MIDCPNIFTY",
  SENSEX: "SENSEX",
  BANKEX: "BANKEX",
};
const aliases: Record<Index, string[]> = {
  "NIFTY 50": ["NIFTY50", "NIFTY"],
  "BANK NIFTY": ["NIFTYBANK", "BANKNIFTY"],
  FINNIFTY: [
    "NIFTYFINANCIAL",
    "NIFTYFINSERVICE",
    "NIFTYFINANCIALSERVICES",
    "FINNIFTY",
  ],
  MIDCPNIFTY: [
    "NIFTYMIDCAPSEL",
    "NIFTYMIDSELECT",
    "NIFTYMIDCAPSELECT",
    "MIDCPNIFTY",
  ],
  SENSEX: ["SENSEX", "BSESENSEX", "SPBSESENSEX"],
  BANKEX: ["BANKEX", "BSEBANKEX", "SPBSEBANKEX"],
};
const exchange = (index: Index) => (prefix(index) === "NIDX" ? "NSE" : "BSE");
export function underlying(csv: string, index: Index) {
  const matches = new Set<string>();
  const others = new Set<string>();
  for (const row of csv.split(/\r?\n/)) {
    const [ex, name, id] = row
      .replaceAll('"', "")
      .split(",")
      .map((s) => s.trim().toUpperCase());
    if (ex === exchange(index) && name && id && /^[1-9]\d{0,11}$/.test(id))
      (aliases[index].includes(name.replace(/[^A-Z0-9]/g, ""))
        ? matches
        : others
      ).add(id);
  }
  if (matches.size !== 1 || others.has([...matches][0]!))
    throw Error("No unique INDstocks index master ID for " + index);
  return [...matches][0]!;
}
const n = z.number().finite().nullish();
const amount = z.number().finite().nonnegative().nullish();
const legSchema = z.object({
  security_id: z
    .union([z.string(), z.number().int().positive()])
    .transform(String)
    .pipe(z.string().regex(/^[1-9]\d{0,11}$/)),
  trading_symbol: z.string().min(1).max(150),
  last_price: amount,
  oi: amount,
  previous_oi: amount,
  volume: amount,
  iv: amount,
  top_bid_price: amount,
  top_ask_price: amount,
  greeks: z.object({ delta: n, gamma: n, theta: n, vega: n }).nullish(),
});
const shape = z.object({
  status: z.literal("success"),
  data: z.object({
    underlying_ltp: z.number().positive().finite(),
    expiry: z.string().date(),
    strikes: z.record(z.object({ ce: z.unknown(), pe: z.unknown() })),
  }),
});
const expiryShape = z.object({
  status: z.literal("success"),
  data: z.array(z.string().date()),
});
export function parseChain(
  value: unknown,
  index: Index,
  expiry: string,
  expiries: string[],
  received: number,
): Chain {
  const response = shape.safeParse(value);
  if (!response.success || response.data.data.expiry !== expiry)
    throw Error("Invalid option chain or wrong expiry.");
  const data = response.data.data;
  const ids = new Set<string>(),
    strikes = new Set<number>();
  const parse = (raw: unknown): Leg | undefined => {
    const parsed = legSchema.safeParse(raw);
    if (!parsed.success) return;
    const x = parsed.data;
    if (ids.has(x.security_id)) throw Error("Ambiguous option contract ID.");
    ids.add(x.security_id);
    return {
      id: x.security_id,
      symbol: x.trading_symbol,
      price: x.last_price ?? undefined,
      oi: x.oi ?? undefined,
      change:
        x.oi != null && x.previous_oi != null
          ? x.oi - x.previous_oi
          : undefined,
      volume: x.volume ?? undefined,
      iv: x.iv ?? undefined,
      bid: x.top_bid_price ?? undefined,
      ask: x.top_ask_price ?? undefined,
      delta: x.greeks?.delta ?? undefined,
      gamma: x.greeks?.gamma ?? undefined,
      theta: x.greeks?.theta ?? undefined,
      vega: x.greeks?.vega ?? undefined,
    };
  };
  const rows: Strike[] = [];
  for (const [k, row] of Object.entries(data.strikes)) {
    const strike = Number(k);
    if (!Number.isFinite(strike) || strike <= 0 || strikes.has(strike))
      throw Error("Invalid strike in option chain.");
    strikes.add(strike);
    rows.push({ strike, CE: parse(row.ce), PE: parse(row.pe) });
  }
  if (!ids.size || rows.length > 101)
    throw Error("No valid contracts for this expiry.");
  rows.sort((a, b) => a.strike - b.strike);
  return { index, expiry, expiries, rows, spot: data.underlying_ltp, received };
}

type Cached<T> = { until: number; task: Promise<T> };
function cached<T>(
  map: Map<string, Cached<T>>,
  key: string,
  now: number,
  ttl: number,
  load: () => Promise<T>,
) {
  const found = map.get(key);
  if (found && found.until > now) return found.task;
  for (const [id, item] of map) if (item.until <= now) map.delete(id);
  const task = load()
    .then((value) => {
      const entry = map.get(key);
      if (entry?.task === task) entry.until = now + ttl;
      return value;
    })
    .catch((error) => {
      if (map.get(key)?.task === task) map.delete(key);
      throw error;
    });
  // Share a pending request even if a slow provider exceeds the cache TTL.
  map.set(key, { until: Infinity, task });
  return task;
}
// Each instance belongs to exactly one authenticated scanner session.
export class OptionService {
  private master = new Map<string, Cached<string>>();
  private expiries = new Map<string, Cached<string[]>>();
  private chains = new Map<string, Cached<Chain>>();
  private charts = new Map<string, Cached<Bar[]>>();
  constructor(private request = fetch) {}
  private async get(
    token: string,
    path: string,
    query: Record<string, string>,
  ) {
    const url = new URL("https://api.indstocks.com/market/" + path);
    url.search = new URLSearchParams(query).toString();
    const r = await marketRequest(this.request, url, token);
    if (!r.ok)
      throw Error(
        r.status === 429
          ? "429 · INDstocks rate limit. Retry later."
          : r.status === 401 || r.status === 403
            ? r.status + " · Check INDstocks token and data permissions."
            : "INDstocks " + path + " returned " + r.status,
      );
    return r;
  }
  private indexMaster(token: string, now: number) {
    return cached(this.master, dateIST(now), now, 3600, async () =>
      (await this.get(token, "instruments", { source: "index" }))
        .text()
        .catch(() => {
          throw Error("Invalid INDstocks instrument master.");
        }),
    );
  }
  async indexHistoryId(token: string, index: Index, now: number) {
    return underlying(await this.indexMaster(token, now), index);
  }
  async indexHistoryIds(token: string, now: number): Promise<IndexMasterRow[]> {
    const csv = await this.indexMaster(token, now);
    return indices.flatMap((index) => {
      try {
        return [{ index, rest: underlying(csv, index) }];
      } catch (error) {
        if (
          error instanceof Error &&
          error.message.startsWith("No unique INDstocks index")
        )
          return [];
        throw error;
      }
    });
  }
  async chain(
    token: string,
    index: Index,
    requested: string | undefined,
    now: number,
  ) {
    if (!token) throw Error("Connect INDstocks in Index Scanner first.");
    const today = dateIST(now);
    const expiries = await cached(
      this.expiries,
      index + today,
      now,
      900,
      async () => {
        const r = await this.get(token, "instruments/expiries", {
          underlying: symbols[index],
          segment: "DERIVATIVE",
        });
        const parsed = expiryShape.safeParse(
          await r.json().catch(() => undefined),
        );
        if (!parsed.success) throw Error("Expiry list unavailable.");
        return [...new Set(parsed.data.data.filter((v) => v >= today))].sort();
      },
    );
    const expiry = requested ?? expiries[0];
    if (!expiry || !expiries.includes(expiry))
      throw Error("No matching expiry. Select nearest or refresh.");
    return cached(this.chains, index + expiry, now, 8, async () => {
      const id = await this.indexHistoryId(token, index, now);
      const r = await this.get(token, "option-chain", {
        exchange: exchange(index),
        segment: "INDEX",
        "underlying-scrip": id,
        expiry,
        strike_count: "50",
      });
      return parseChain(
        await r.json().catch(() => undefined),
        index,
        expiry,
        expiries,
        now,
      );
    });
  }
  async view(
    token: string,
    q: typeof chainRequest._output,
    now: number,
    feed: HistoryFeed,
  ): Promise<ChainView> {
    const chain = await this.chain(token, q.index, q.expiry, now);
    const row =
      q.strike === undefined
        ? pickStrike(chain.rows, chain.spot, q.side, q.itm)
        : chain.rows.find((r) => r.strike === q.strike);
    const selected = { side: q.side, strike: row?.strike ?? q.strike ?? 0 };
    const leg = row?.[q.side];
    if (!leg)
      return {
        chain,
        selected,
        bars: [],
        chartError: "Selected contract unavailable. Try ATM or another strike.",
      };
    const code = (exchange(q.index) === "NSE" ? "NFO_" : "BFO_") + leg.id;
    try {
      const bars = await cached(
        this.charts,
        code + chain.expiry,
        now,
        15,
        async () => {
          const result = await feed.read(
            token,
            [code],
            now,
            session(now).open - 6 * 86400,
          );
          return (result.get(code) ?? []).slice(-90);
        },
      );
      return {
        chain,
        selected,
        bars,
        chartError: bars.length ? undefined : "No completed option candles.",
      };
    } catch {
      return {
        chain,
        selected,
        bars: [],
        chartError: "Option history unavailable.",
      };
    }
  }
}
