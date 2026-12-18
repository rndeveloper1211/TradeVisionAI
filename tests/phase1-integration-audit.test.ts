import { EventEmitter } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import { HistoryFeed, Stream } from "../src/main/indices/feed";
import { IndexScanner } from "../src/main/indices/scanner";
import { historyBars, indCandles } from "../src/main/browser/indstocks";
import { clean } from "../src/main/indices/analysis";
import { defaults, indices, modes } from "../src/shared/indices";
import {
  chooseDailyTrade,
  type Candidate,
  type DailyTrade,
} from "../src/shared/daily-trade";
import { chartSetups } from "../src/main/browser/strategy-adapter";
import { evaluate, modules } from "../src/shared/research/engine";
import { defaults as settings } from "../src/shared/research/config";

const open = Date.UTC(2026, 11, 15, 3, 45) / 1000;
const close = open + 3600;
const now = close + 4;
const index = "NIFTY 50" as const;
const dummy = "test-only";
const candle = (ts: number, c = 101) => ({ ts, o: 100, h: 112, l: 99, c });
const row = { time: open, open: 100, high: 112, low: 99, close: 101 };
const config = () => structuredClone(defaults);
const candidate: Candidate = {
  index,
  strategy: "Big Bar",
  time: close,
  minutes: 5,
  direction: "Long",
  entry: 100,
  stop: 98,
  target: 104,
  validation: "Verified",
  source: "Hybrid",
  version: "test",
  trend: true,
  ema: true,
  clean: true,
  volume: true,
};
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("normalizes REST timestamps once, removes conflicts, malformed rows, weekends and forming candles", () => {
  const second = open + 60;
  const rows = [
    candle(second),
    candle(open * 1000),
    candle(open),
    candle(second, 103),
    candle(open + 120),
    candle(open + 180),
    { ...candle(open + 240), o: -1 },
    { ...candle(open + 300), v: -5 },
    { ts: open + 360 },
    candle(open + 420),
    candle((open + 86400 * 4) * 1000),
  ];
  expect(historyBars({ candles: rows }, open + 422)).toEqual([
    row,
    { ...row, time: open + 120 },
    { ...row, time: open + 180 },
  ]);
  expect(clean([{ ...row, time: open + 86400 * 4 }], open + 86400 * 5)).toEqual(
    [],
  );
  expect(historyBars({ candles: [candle(open)] }, open + 59)).toEqual([]);
  expect(historyBars({ candles: null }, now)).toEqual([]);
});

it("uses the same conflict handling in the direct INDmoney candle watch", async () => {
  const request = vi.fn(async () =>
    Response.json({
      success: true,
      data: {
        NSE_13: {
          candles: [
            candle(open * 1000),
            candle(open),
            candle(open + 60),
            candle(open + 60, 102),
            candle(open + 120),
          ],
        },
      },
    }),
  );
  const res = await indCandles(
    {
      type: "indCandles",
      code: "NSE_13",
      minutes: 1,
      token: dummy,
    },
    open + 124,
    request,
  );
  expect(res.bars).toEqual([{ ...row, time: open + 60 }]);
  expect(res.feed).toBe("Waiting for data");
  await expect(
    indCandles(
      {
        type: "indCandles",
        code: "NSE_0",
        minutes: 1,
        token: dummy,
      },
      now,
      request,
    ),
  ).resolves.toMatchObject({ stop: true, bars: [] });
  expect(request).toHaveBeenCalledTimes(1);
});

it("isolates authenticated REST requests, rejects unrelated instruments, and reuses a successful same-minute batch briefly", async () => {
  const request = vi.fn(
    async (_url: RequestInfo | URL, options?: RequestInit) => {
      const token = (options?.headers as Record<string, string>).Authorization;
      return Response.json({
        success: true,
        data: {
          NIDX_13: {
            candles: [candle(open, token === "test-one" ? 101 : 109)],
          },
          NIDX_14: { candles: "malformed" },
          NIDX_99: { candles: [candle(open)] },
        },
      });
    },
  );
  const feed = new HistoryFeed(request);
  const [a, b] = await Promise.all([
    feed.read("test-one", ["NIDX_13"], now),
    feed.read("test-two", ["NIDX_13"], now),
  ]);
  expect(a.get("NIDX_13")?.[0]?.close).toBe(101);
  expect(b.get("NIDX_13")?.[0]?.close).toBe(109);
  expect(await feed.read("test-one", ["NIDX_13"], now)).toEqual(a);
  expect(request).toHaveBeenCalledTimes(2);
  const partial = await feed.read("test-two", ["NIDX_13", "NIDX_14"], now);
  expect([...partial.keys()]).toEqual(["NIDX_13", "NIDX_14"]);
  expect(partial.get("NIDX_13")).toHaveLength(1);
  expect(partial.get("NIDX_14")).toEqual([]);
});

const socket = () =>
  Object.assign(new EventEmitter(), {
    readyState: 1,
    send: vi.fn(),
    terminate: vi.fn(),
  });
it("backs off on synchronous WebSocket failures and ignores stale events from a detached connection", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now * 1000);
  const c = config();
  c.byIndex[index].stream = "11";
  const old = socket(),
    next = socket();
  old.send.mockImplementationOnce(() => {
    throw Error("socket went away");
  });
  const create = vi.fn().mockReturnValueOnce(old).mockReturnValue(next);
  const stream = new Stream(create);
  expect(() => stream.sync(dummy, c, [index], now)).not.toThrow();
  expect(stream.status).toBe("Disconnected");
  stream.sync(dummy, c, [index], now + 1);
  expect(create).toHaveBeenCalledTimes(1);
  vi.setSystemTime((now + 2) * 1000);
  stream.sync(dummy, c, [index], now + 2);
  expect(next.send).toHaveBeenCalledTimes(1);
  const message = Buffer.from(
    JSON.stringify({
      mode: "quote",
      instrument: "NIDX:11",
      timestamp: (now + 2) * 1000,
      data: { close: 100 },
    }),
  );
  old.emit("message", message);
  expect(stream.ticks.size).toBe(0);
  next.emit("message", message);
  expect(stream.ticks.get(index)?.price).toBe(100);
  next.emit("error", Error("network"));
  expect(stream.status).toBe("Disconnected");
  expect(stream.ticks.size).toBe(0);
  expect(stream.developing.size).toBe(0);
  stream.close();
});

it("rejects bare IDs that collide even when the other exchange is not subscribed", () => {
  const c = config();
  c.byIndex[index].stream = "11";
  c.byIndex.BANKEX.stream = "11";
  const stream = new Stream(() => socket());
  stream.sync(dummy, c, [index], now);
  const quote = { mode: "quote", timestamp: now * 1000, data: { close: 100 } };
  stream.receive({ ...quote, instrument: "11" }, now * 1000);
  expect(stream.ticks.size).toBe(0);
  stream.receive({ ...quote, instrument: "NIDX:11" }, now * 1000);
  expect(stream.ticks.get(index)?.price).toBe(100);
  stream.close();
});

it("recovers an interior gap outside the tail and keeps REST analysis running with a failed socket", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now * 1000);
  const c = config();
  c.autoStart = true;
  Object.assign(c.byIndex[index], { rest: "13", stream: "11", alerts: true });
  const calls: URL[] = [];
  let missing = true;
  const fetcher = vi.fn(async (url: URL) => {
    if (url.pathname.endsWith("/instruments"))
      return new Response("NSE,NIFTY 50,13");
    if (url.pathname.endsWith("/expiries"))
      return Response.json({ status: "success", data: ["2026-12-31"] });
    // The original test requires one real paper selection after repair.
    // Supply an independently matched, liquid ATM option fixture rather
    // than letting numeric spot volume falsely earn confirmation points.
    if (url.pathname.endsWith("/option-chain")) {
      const leg = (id: number, delta: number) => ({
        security_id: String(id),
        trading_symbol: "TEST" + id,
        last_price: 100,
        oi: 500,
        volume: 1000,
        top_bid_price: 100,
        top_ask_price: 101,
        greeks: { delta },
      });
      return Response.json({
        status: "success",
        data: {
          underlying_ltp: 159.9,
          expiry: "2026-12-31",
          strikes: { "160": { ce: leg(51, 0.5), pe: leg(52, -0.5) } },
        },
      });
    }
    calls.push(url);
    return Response.json({
      success: true,
      data: {
        NIDX_13: {
          candles: Array.from({ length: 60 }, (_, j) => ({
            ts: open + j * 60,
            o: 100 + j,
            h: 101 + j,
            l: 99 + j,
            c: 100.9 + j,
            v: j >= 55 ? 200 : 100,
          })).filter((_, j) => !missing || j !== 2),
        },
      },
    });
  });
  vi.stubGlobal("fetch", fetcher);
  const stream = new Stream(() => {
    throw Error("WebSocket constructor failed");
  });
  const notify = vi.fn();
  const scanner = new IndexScanner(
    c,
    notify,
    async () => {},
    undefined,
    stream,
  );
  try {
    await scanner.command({ type: "indexConnect", token: dummy });
    await vi.waitFor(() =>
      expect(scanner.snapshot().rows[0]?.note).toMatch(/incomplete/),
    );
    expect(scanner.snapshot().history).toHaveLength(0);
    expect(notify).not.toHaveBeenCalled();
    missing = false;
    vi.setSystemTime((now + 13) * 1000);
    await scanner.tick(now + 13);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.searchParams.get("start_time")).toBe(String(open * 1000));
    expect(scanner.snapshot().rows[0]?.signals).toHaveLength(1);
    expect(scanner.snapshot().socket).toMatch(/^Disconnected/);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0]?.[0]?.evidence).toContain("ATM liquidity +15");
    expect(notify.mock.calls[0]?.[0]?.evidence).not.toContain("Volume +15");
    // A previously published row must not look live while the new minute is missing.
    vi.setSystemTime((now + 60) * 1000);
    expect(scanner.snapshot().rows[0]?.signals).toEqual([]);
    expect(scanner.snapshot().rows[0]?.status).toBe("Data Unavailable");
  } finally {
    scanner.dispose();
  }
});

it("checks the configured index master before research or manual premium history", async () => {
  const c = config();
  c.byIndex[index].rest = "99";
  const request = vi.fn(async () => new Response("NSE,NIFTY 50,13"));
  vi.stubGlobal("fetch", request);
  const scanner = new IndexScanner(c, vi.fn(), async () => {});
  try {
    await scanner.command({ type: "indexConnect", token: dummy });
    await expect(scanner.researchHistory([index], now)).resolves.toEqual(
      new Map([[index, []]]),
    );
    await expect(
      scanner.premium(
        {
          type: "premiumFeed",
          index,
          expiry: "2026-12-31",
          CE: { id: "21", strike: 100 },
          PE: { id: "22", strike: 100 },
        },
        now,
      ),
    ).rejects.toThrow("History ID mismatch");
    expect(request.mock.calls.length).toBeGreaterThan(0);
  } finally {
    scanner.dispose();
  }
});

it("does not retry a rejected master request separately for every configured index", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now * 1000);
  const c = config();
  c.autoStart = true;
  c.mode = modes[2];
  indices.forEach((i, j) => (c.byIndex[i].rest = String(j + 1)));
  const request = vi.fn(async () => new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", request);
  const scanner = new IndexScanner(c, vi.fn(), async () => {});
  try {
    await scanner.command({ type: "indexConnect", token: dummy });
    await vi.waitFor(() =>
      expect(
        scanner.snapshot().rows.every((r) => r.note?.includes("401")),
      ).toBe(true),
    );
    expect(scanner.snapshot().history).toEqual([]);
    expect(request).toHaveBeenCalledTimes(1);
    vi.setSystemTime((now + 20) * 1000);
    await scanner.tick(now + 20);
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    scanner.dispose();
  }
});

it("gives the running index scanner ownership and adopts the same day's lock across pre-existing instances", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now * 1000);
  const c = config();
  c.byIndex[index].alerts = true;
  let stored: DailyTrade | undefined;
  const notify = vi.fn(),
    save = vi.fn((_day: number, t: DailyTrade) => {
      stored = t;
    });
  const make = () =>
    new IndexScanner(c, notify, async () => {}, undefined, undefined, {
      load: () => stored,
      save,
    });
  const a = make(),
    b = make();
  await a.command({ type: "indexAction", action: "start" });
  expect(a.selectPaper([candidate], now, "research")).toBeUndefined();
  expect(a.selectPaper([candidate], now, "index")).toMatchObject({
    source: "Hybrid",
  });
  expect(
    b.selectPaper([{ ...candidate, strategy: "15m ORB" }], now, "research"),
  ).toBeUndefined();
  expect(b.snapshot().dailyTrade).toEqual(a.snapshot().dailyTrade);
  expect(save).toHaveBeenCalledTimes(1);
  expect(notify).toHaveBeenCalledTimes(1);
  a.dispose();
  b.dispose();
});

it("adopts an exclusive-write race winner without a duplicate alert and skips malformed scoring candidates", () => {
  const c = config();
  c.byIndex[index].alerts = true;
  const winner = chooseDailyTrade(undefined, [candidate], now)!;
  let stored: DailyTrade | undefined;
  const notify = vi.fn();
  const scanner = new IndexScanner(
    c,
    notify,
    async () => {},
    undefined,
    undefined,
    {
      load: () => stored,
      save: () => {
        stored = winner;
        throw Error("EEXIST");
      },
    },
  );
  expect(scanner.selectPaper([candidate], now)).toBeUndefined();
  expect(scanner.snapshot().dailyTrade).toEqual(winner);
  expect(scanner.snapshot().dailyIssue).toBeUndefined();
  expect(notify).not.toHaveBeenCalled();
  expect(
    chooseDailyTrade(
      undefined,
      [{ ...candidate, time: close + 0.1 }, candidate],
      now,
    ),
  ).toEqual(winner);
  expect(
    chooseDailyTrade(undefined, [{ ...candidate, minutes: Infinity }], now),
  ).toBeUndefined();
});

it("does not label a non-adjacent historical day as the previous trading day", () => {
  const prior = open - 2 * 86400; // Sunday, not the preceding trading day.
  const older = prior - 3 * 86400; // A Thursday, while Tuesday's Monday is missing.
  const tape = [
    ...Array.from({ length: 75 }, (_, j) => ({
      ...row,
      time: older + j * 300,
    })),
    ...Array.from({ length: 3 }, (_, j) => ({ ...row, time: open + j * 300 })),
  ];
  const run = evaluate(tape, open + 900, settings, [modules[4]!.name], 5);
  chartSetups(run, {
    type: "research",
    mode: "INDmoney",
    indices: [index],
    follow: false,
    selected: [modules[4]!.name],
    settings,
    draw: false,
    layers: ["levels"],
  });
  expect(
    run.zones.some((z) => z.name === "PDH / PDL" || z.name === "PDC"),
  ).toBe(false);
});

it("rejects a valid-looking option ID that belongs to the wrong side or strike before requesting its candles", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now * 1000);
  const expiry = "2026-12-31";
  const request = vi.fn(async (url: URL) => {
    if (url.pathname.endsWith("/instruments"))
      return new Response("NSE,NIFTY 50,13");
    if (url.pathname.endsWith("expiries"))
      return Response.json({ status: "success", data: [expiry] });
    if (url.pathname.endsWith("option-chain"))
      return Response.json({
        status: "success",
        data: {
          underlying_ltp: 100,
          expiry,
          strikes: {
            "100": {
              ce: { security_id: "21", trading_symbol: "TEST CE" },
              pe: { security_id: "22", trading_symbol: "TEST PE" },
            },
          },
        },
      });
    throw Error("Unexpected historical request");
  });
  vi.stubGlobal("fetch", request);
  const c = config();
  const scanner = new IndexScanner(c, vi.fn(), async () => {});
  try {
    await scanner.command({ type: "indexConnect", token: dummy });
    // Connect without an active history ID to isolate this explicit request.
    c.byIndex[index].rest = "13";
    await expect(
      scanner.premium(
        {
          type: "premiumFeed",
          index,
          expiry,
          CE: { id: "22", strike: 100 },
          PE: { id: "21", strike: 100 },
        },
        now,
      ),
    ).rejects.toThrow(/Option ID does not match/);
    expect(
      request.mock.calls.every(([url]) => !url.pathname.includes("historical")),
    ).toBe(true);
  } finally {
    scanner.dispose();
  }
});
