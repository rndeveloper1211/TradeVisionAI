import { clean } from "./analysis";
import {
  prefix,
  type Index,
  type Config,
  type Bar,
} from "../../shared/indices";
import { marketRequest, session } from "../browser/indstocks";
import { z } from "zod";
import WS from "ws";

const quote = z.object({
  mode: z.literal("quote"),
  instrument: z.union([z.string(), z.number()]),
  timestamp: z.number().int(),
  data: z.object({
    close: z.number().positive(),
    prev_close: z.number().positive().optional(),
  }),
});
export type Tick = { price: number; previous?: number; time: number };
export function mapping(c: Config, i: Index, field: "rest" | "stream") {
  const id = c.byIndex[i][field];
  if (
    !id ||
    !/^[1-9]\d{0,11}$/.test(id) ||
    Object.entries(c.byIndex).some(
      ([other, v]) =>
        other !== i && prefix(other as Index) === prefix(i) && v[field] === id,
    )
  )
    return;
  return prefix(i) + (field === "rest" ? "_" : ":") + id;
}

export class Stream {
  private socket?: WS;
  private subscriptions = new Map<string, Index>();
  private retry = 0;
  private failures = 0;
  private last = 0;
  status = "Disconnected";
  ticks = new Map<Index, Tick>();
  developing = new Map<Index, Bar>();
  constructor(
    private create = (token: string) =>
      new WS("wss://ws-prices.indstocks.com/api/v1/ws/prices", {
        headers: { Authorization: token },
        handshakeTimeout: 9000,
        maxPayload: 1024 * 1024,
      }),
  ) {}
  close() {
    const old = this.socket;
    this.socket = undefined;
    old?.terminate();
    this.subscriptions.clear();
    this.ticks.clear();
    this.developing.clear();
    this.status = "Disconnected";
    this.retry = this.failures = 0;
  }
  sync(token: string, c: Config, wanted: Index[], now: number) {
    const next = new Map<string, Index>();
    for (const i of wanted) {
      const id = mapping(c, i, "stream");
      if (id) next.set(id, i);
    }
    if (!token || !next.size) {
      this.close();
      return;
    }
    if (this.socket && now - this.last > 60) {
      this.close();
      this.retry = now + 5;
    }
    if (!this.socket) {
      if (now < this.retry) return;
      this.status = "Connecting";
      this.last = now;
      const ws = (this.socket = this.create(token));
      ws.on("error", () => ws.terminate());
      ws.on("close", () => {
        if (ws !== this.socket) return;
        this.socket = undefined;
        this.subscriptions.clear();
        this.ticks.clear();
        this.developing.clear();
        this.status = "Disconnected";
        this.retry =
          Date.now() / 1000 + Math.min(120, 2 ** Math.min(++this.failures, 7));
      });
      ws.on("open", () => {
        if (ws === this.socket) this.status = "Connected";
      });
      ws.on("message", (message) => {
        if (ws !== this.socket) return;
        try {
          this.receive(JSON.parse(message.toString()), Date.now());
        } catch {
          return;
        }
      });
    }
    const ws = this.socket;
    if (ws.readyState !== 1) return;
    const send = (action: string, instruments: string[]) => {
      if (instruments.length)
        ws.send(JSON.stringify({ action, mode: "quote", instruments }));
    };
    const removed = [...this.subscriptions.keys()].filter(
      (k) => this.subscriptions.get(k) !== next.get(k),
    );
    for (const k of removed) {
      const i = this.subscriptions.get(k)!;
      this.ticks.delete(i);
      this.developing.delete(i);
    }
    send("unsubscribe", removed);
    send(
      "subscribe",
      [...next.keys()].filter((k) => next.get(k) !== this.subscriptions.get(k)),
    );
    this.subscriptions = next;
  }
  receive(raw: unknown, now: number) {
    const result = quote.safeParse(raw);
    if (!result.success) return;
    const { instrument, timestamp, data } = result.data;
    if (timestamp > now + 3000 || now - timestamp > 60000) return;
    const matches = [...this.subscriptions].filter(
      ([key]) =>
        key === String(instrument) || key.split(":")[1] === String(instrument),
    );
    if (matches.length !== 1) return;
    const i = matches[0]![1];
    if ((this.ticks.get(i)?.time ?? 0) >= timestamp / 1000) return;
    this.last = now / 1000;
    const time = Math.floor(timestamp / 60000) * 60;
    const prior = this.developing.get(i);
    const close = data.close;
    this.developing.set(
      i,
      prior?.time === time
        ? {
            ...prior,
            high: Math.max(prior.high, close),
            low: Math.min(prior.low, close),
            close,
          }
        : { time, open: close, high: close, low: close, close },
    );
    this.failures = 0;
    this.ticks.set(i, {
      time: timestamp / 1000,
      price: data.close,
      previous: data.prev_close,
    });
  }
}

const history = z.object({
  success: z.literal(true),
  data: z.record(
    z.object({
      candles: z
        .array(
          z.object({
            ts: z.number(),
            o: z.number(),
            h: z.number(),
            l: z.number(),
            c: z.number(),
            v: z.number().finite().nonnegative().nullish(),
          }),
        )
        .nullable(),
    }),
  ),
});
export class HistoryFeed {
  private inflight = new Map<string, Promise<Map<string, Bar[]>>>();
  private retry = 0;
  constructor(private request = fetch) {}
  async read(
    token: string,
    codes: string[],
    now: number,
    from = session(now).open - 6 * 86400,
  ) {
    const ids = [...new Set(codes)].sort();
    const result = new Map<string, Bar[]>();
    if (Date.now() < this.retry) throw Error("Provider backoff");
    for (let i = 0; i < ids.length; i += 5) {
      const batch = ids.slice(i, i + 5);
      const key =
        batch.join(",") + "/" + from + "/" + Math.floor((now - 2) / 60);
      let task = this.inflight.get(key);
      if (!task) {
        task = this.load(token, batch, now, from).finally(() =>
          this.inflight.delete(key),
        );
        this.inflight.set(key, task);
      }
      for (const [k, v] of await task) result.set(k, v);
    }
    return result;
  }
  private async load(
    token: string,
    codes: string[],
    now: number,
    from: number,
  ) {
    const url = new URL("https://api.indstocks.com/market/historical/1minute");
    url.search = new URLSearchParams({
      "scrip-codes": codes.join(","),
      start_time: String(from * 1000),
      end_time: String((now - 2) * 1000),
    }).toString();
    const res = await marketRequest(this.request, url, token);
    if (res.status === 400) return new Map<string, Bar[]>();
    if (!res.ok) {
      this.retry =
        Date.now() +
        (res.status === 429
          ? Math.max(60, Number(res.headers.get("retry-after")) || 0)
          : res.status >= 500
            ? 15
            : 60) *
          1000;
      throw Error(
        res.status === 429
          ? "429 · Rate limited. Retry after backoff."
          : res.status === 401 || res.status === 403
            ? res.status + " · Check API access token and permissions"
            : "Provider unavailable",
      );
    }
    const result = history.safeParse(await res.json());
    if (!result.success) throw Error("Invalid provider data");
    return new Map(
      codes.map((code) => [
        code,
        clean(
          (result.data.data[code]?.candles ?? []).map((b) => ({
            time: b.ts,
            open: b.o,
            high: b.h,
            low: b.l,
            close: b.c,
            ...(b.v != null ? { volume: b.v } : {}),
          })),
          now - 2,
        ),
      ]),
    );
  }
}
