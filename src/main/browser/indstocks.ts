import { z } from "zod";
import type { Command } from "../../shared/schemas/ipc";
import type { Bar } from "../../shared/indices";

type Request = Extract<Command, { type: "indCandles" }>;

export const historyResponse = z.object({
  success: z.literal(true),
  data: z.record(z.unknown()),
});
const historyRow = z.object({
  ts: z.number().int(),
  o: z.number().finite(),
  h: z.number().finite(),
  l: z.number().finite(),
  c: z.number().finite(),
  v: z.number().finite().nonnegative().nullish(),
});
const historySeries = z.object({ candles: z.array(z.unknown()).nullable() });

export function session(now: number) {
  const day = Math.floor((now + 19800) / 86400);
  const open = day * 86400 + 13500;
  const weekend = [0, 6].includes(new Date(day * 86400000).getUTCDay());
  return { open, end: open + 22500, weekend };
}

// Both history consumers use open timestamps in Unix seconds internally.
export function closedBars(bars: Bar[], asOf: number, step = 60) {
  const byTime = new Map<number, Bar>();
  const conflicts = new Set<number>();
  for (const b of bars) {
    const { time, open, high, low, close, volume } = b;
    const s = session(time);
    if (
      !Number.isSafeInteger(time) ||
      s.weekend ||
      time < s.open ||
      time >= s.end ||
      (time - s.open) % step ||
      Math.min(time + step, s.end) > asOf ||
      ![open, high, low, close].every((v) => Number.isFinite(v) && v > 0) ||
      high < Math.max(open, close) ||
      low > Math.min(open, close) ||
      (volume !== undefined && (!Number.isFinite(volume) || volume < 0))
    )
      continue;
    const old = byTime.get(time);
    if (
      old &&
      (old.open !== open ||
        old.high !== high ||
        old.low !== low ||
        old.close !== close ||
        old.volume !== volume)
    )
      conflicts.add(time);
    byTime.set(time, b);
  }
  return [...byTime.values()]
    .filter((b) => !conflicts.has(b.time))
    .sort((a, b) => a.time - b.time);
}

export function historyBars(raw: unknown, asOf: number, step = 60) {
  const series = historySeries.safeParse(raw);
  if (!series.success) return undefined;
  const rows: Bar[] = [];
  for (const rawRow of series.data.candles ?? []) {
    const row = historyRow.safeParse(rawRow);
    if (!row.success) continue;
    const { ts, o, h, l, c, v } = row.data;
    rows.push({
      time: ts >= 1e12 ? ts / 1000 : ts,
      open: o,
      high: h,
      low: l,
      close: c,
      ...(v != null ? { volume: v } : {}),
    });
  }
  return closedBars(rows, asOf, step);
}

// Share the data quota across the browser watch and index scanner.
const localLimits = new WeakSet<Response>();
export const locallyLimited = (response: Response) => localLimits.has(response);
function localRateLimit() {
  const response = new Response(null, { status: 429 });
  localLimits.add(response);
  return response;
}
let nextSlot = 0;
let blockedUntil = 0;
export class MarketConnectionError extends Error {}

export function marketFailure(error: unknown): string {
  // A fetch error can reflect the entire Authorization value. Only emit fixed text.
  const e = error as {
    name?: unknown;
    code?: unknown;
    cause?: { code?: unknown; message?: unknown };
  } | null;
  const code = e?.cause?.code ?? e?.code;
  if (e?.name === "TimeoutError" || e?.name === "AbortError")
    return "INDstocks request timed out.";
  if (e?.cause?.message === "unexpected redirect")
    return "Unexpected redirect. Check broker URL and network sign-in.";
  const codes = [
    "ENOTFOUND",
    "EAI_AGAIN",
    "ECONNREFUSED",
    "ECONNRESET",
    "EHOSTUNREACH",
    "ENETUNREACH",
    "EACCES",
    "ETIMEDOUT",
    "UND_ERR_SOCKET",
    "UND_ERR_CONNECT_TIMEOUT",
    "UND_ERR_HEADERS_TIMEOUT",
    "CERT_HAS_EXPIRED",
    "DEPTH_ZERO_SELF_SIGNED_CERT",
    "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
    "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
    "SELF_SIGNED_CERT_IN_CHAIN",
    "ERR_TLS_CERT_ALTNAME_INVALID",
    "ERR_INVALID_CHAR",
  ];
  if (typeof code === "string" && codes.includes(code))
    return "INDstocks connection failed (" + code + ").";
  return "INDstocks request timed out or disconnected.";
}

export async function marketRequest(
  request: typeof fetch,
  url: URL,
  token: string,
) {
  const now = performance.now();
  const slot = Math.max(now, nextSlot);
  if (now < blockedUntil || slot - now > 2000) return localRateLimit();
  nextSlot = slot + 260;
  if (slot > now)
    await new Promise((resolve) => setTimeout(resolve, slot - now));
  if (performance.now() < blockedUntil) return localRateLimit();
  if (/[^\x21-\x7e]/.test(token))
    throw new MarketConnectionError(
      "Invalid access token format. Paste the raw token on one line without spaces or a Bearer prefix.",
    );
  const response = await request(url, {
    headers: { Authorization: token },
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  }).catch((error: unknown) => {
    throw new MarketConnectionError(marketFailure(error));
  });
  if (response.status === 429)
    blockedUntil =
      performance.now() +
      Math.max(60, Number(response.headers.get("retry-after")) || 0) * 1000;
  return response;
}

export async function indCandles(
  { code, minutes, token }: Request,
  now = Math.floor(Date.now() / 1000),
  request = fetch,
) {
  if (!/^(NSE|BSE)_[1-9]\d{0,11}$/.test(code))
    return { feed: "Invalid scrip code", bars: [], stop: true };
  const { open, end, weekend } = session(now);
  const step = minutes * 60;
  if (weekend || now < open || now >= end + 60)
    return { feed: "Closed", bars: [] };
  if (now < open + step + 2)
    return { feed: "Waiting for first close", bars: [] };
  const url = new URL(
    "https://api.indstocks.com/market/historical/" + minutes + "minute",
  );
  url.search = new URLSearchParams({
    "scrip-codes": code,
    start_time: String(open * 1000),
    end_time: String(Math.min(now, end) * 1000),
  }).toString();
  try {
    const response = await marketRequest(request, url, token);
    if ([401, 403].includes(response.status))
      return {
        feed: "Check access token or API permissions",
        bars: [],
        stop: true,
      };
    if (response.status === 429)
      return { feed: "API rate limit reached", bars: [], stop: true };
    if (!response.ok)
      return {
        feed: "INDstocks error " + response.status,
        bars: [],
        stop: response.status < 500,
      };
    const data = historyResponse.safeParse(await response.json());
    const rows = data.success
      ? historyBars(data.data.data[code], now - 2, step)
      : undefined;
    if (rows === undefined)
      return { feed: "Check scrip code and API access", bars: [], stop: true };
    const bars = rows
      .filter((b) => b.time >= open && b.time < end)
      .slice(-5)
      .reverse()
      .map(({ time, open, high, low, close }) => ({
        time: Math.min(time + step, end),
        open,
        high,
        low,
        close,
      }));
    return {
      feed:
        now >= end
          ? "Closed"
          : bars.length && now - 2 - bars[0]!.time < step
            ? "LIVE"
            : "Waiting for data",
      bars,
    };
  } catch {
    return { feed: "INDstocks unavailable • retrying", bars: [] };
  }
}
