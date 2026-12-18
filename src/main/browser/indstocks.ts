import { z } from "zod";
import type { Command } from "../../shared/schemas/ipc";

type Request = Extract<Command, { type: "indCandles" }>;
const responseSchema = z.object({
  success: z.literal(true),
  data: z.record(
    z.object({
      candles: z
        .array(
          z.object({
            ts: z.number().int(),
            o: z.number().finite(),
            h: z.number().finite(),
            l: z.number().finite(),
            c: z.number().finite(),
          }),
        )
        .nullable(),
    }),
  ),
});

export function session(now: number) {
  const day = Math.floor((now + 19800) / 86400);
  const open = day * 86400 + 13500;
  const weekend = [0, 6].includes(new Date(day * 86400000).getUTCDay());
  return { open, end: open + 22500, weekend };
}

// Share the data quota across the browser watch and index scanner.
let nextSlot = 0;
let blockedUntil = 0;
export async function marketRequest(
  request: typeof fetch,
  url: URL,
  token: string,
) {
  const now = performance.now();
  const slot = Math.max(now, nextSlot);
  if (now < blockedUntil || slot - now > 2000)
    return new Response(null, { status: 429 });
  nextSlot = slot + 260;
  if (slot > now)
    await new Promise((resolve) => setTimeout(resolve, slot - now));
  if (performance.now() < blockedUntil)
    return new Response(null, { status: 429 });
  const response = await request(url, {
    headers: { Authorization: token },
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  }).catch(() => {
    throw Error("INDstocks request timed out or disconnected.");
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
    const data = responseSchema.safeParse(await response.json());
    const rows = data.success ? data.data.data[code]?.candles : undefined;
    if (rows === undefined)
      return { feed: "Check scrip code and API access", bars: [], stop: true };
    const bars = (rows ?? [])
      .filter(
        ({ ts, o, h, l, c }) =>
          ts >= open &&
          ts < end &&
          (ts - open) % step === 0 &&
          Math.min(ts + step, end) <= now - 2 &&
          h >= Math.max(o, c) &&
          l <= Math.min(o, c),
      )
      .sort((a, b) => b.ts - a.ts)
      .slice(0, 5)
      .map(({ ts, o, h, l, c }) => ({
        time: Math.min(ts + step, end),
        open: o,
        high: h,
        low: l,
        close: c,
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
