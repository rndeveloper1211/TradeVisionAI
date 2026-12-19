import { it, expect, vi, afterEach } from "vitest";
import { IndexScanner } from "../src/main/indices/scanner";
import { HistoryFeed, Stream, mapping } from "../src/main/indices/feed";
import {
  analyze,
  aggregate,
  clean,
  parseHistory,
  inSession,
} from "../src/main/indices/analysis";
import {
  indices,
  selected,
  instruments,
  defaults,
  modes,
  configSchema,
  executions,
  type Config,
} from "../src/shared/indices";
import { EventEmitter } from "node:events";
import { setImmediate as yieldTurn } from "node:timers/promises";

const open = Date.UTC(2026, 11, 15, 3, 45) / 1000;
const now = open + 3604;
const bars = Array.from({ length: 60 }, (_, j) => ({
  time: open + j * 60,
  open: 100 + j,
  high: 101 + j,
  low: 99 + j,
  close: 100.9 + j,
}));
const csv = [
  "time,open,high,low,close",
  ...bars.map((b) => Object.values(b).join(",")),
].join("\n");
const config = () => structuredClone(defaults);
function mapped() {
  const c = config();
  indices.forEach((i, j) =>
    Object.assign(c.byIndex[i], {
      rest: String(j + 1),
      stream: String(j + 11),
      alerts: true,
    }),
  );
  return c;
}
function setup(c: Config) {
  const notify = vi.fn();
  const save = vi.fn(async () => {});
  const scanner = new IndexScanner(c, notify, save);
  const action = (
    action: "start" | "stop" | "pause" | "resume" | "analyze" | "clear",
  ) => scanner.command({ type: "indexAction", action });
  return { scanner, notify, save, action };
}
async function settle() {
  for (let i = 0; i < 12; i++) await yieldTurn();
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it("resolves all 64 checkbox combinations, single index overrides and defaults", () => {
  const c = config();
  expect(configSchema.parse(JSON.parse(JSON.stringify(c)))).toEqual(c);
  expect(selected(c)).toEqual(["NIFTY 50"]);
  expect(c.byIndex.SENSEX).toMatchObject({
    primary: 5,
    confirm: [1, 3],
    higher: 15,
    start: "09:15",
    end: "11:00",
  });
  c.mode = modes[1];
  for (let mask = 0; mask < 64; mask++) {
    c.multiple = indices.filter((_, j) => mask & (1 << j));
    expect(selected(c)).toEqual(c.multiple);
  }
  c.mode = modes[2];
  c.byIndex.BANKEX.enabled = false;
  expect(selected(c)).toEqual(indices.slice(0, 5));
  c.chart = "SENSEX";
  c.follow = true;
  expect(selected(c)).toEqual(["SENSEX"]);
  c.follow = false;
  c.watch = ["BANKEX"];
  expect(instruments(c, true)).toHaveLength(6);
  expect(instruments(c, false)).toEqual(["SENSEX", "BANKEX"]);
});
it.each(indices)(
  "analyzes only %s manually outside hours and never alerts",
  async (index) => {
    const c = config();
    c.single = index;
    const { scanner, action, notify } = setup(c);
    await scanner.command({ type: "indexImport", index, csv });
    await action("analyze");
    await settle();
    const s = scanner.snapshot();
    expect(s.state).toBe("Idle");
    expect(s.rows.filter((r) => r.analyzed).map((r) => r.index)).toEqual([
      index,
    ]);
    expect(s.history).toMatchObject([
      { index, historical: true, entry: 159.9, strategy: "Range breakout" },
    ]);
    expect(notify).not.toHaveBeenCalled();
    await action("clear");
    expect(scanner.snapshot().history).toHaveLength(0);
  },
);
it("runs six independent analyses, changes charts, pauses, resumes and deduplicates alerts", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now * 1000);
  const c = mapped();
  c.mode = modes[2];
  c.execution = executions[0];
  c.allAlerts = false;
  c.alertList = ["BANKEX"];
  for (const i of indices) c.byIndex[i].stream = "";
  const fetcher = vi.fn(async (url: URL) => {
    if (url.pathname.endsWith("/instruments"))
      return new Response(
        indices
          .map(
            (name, j) => (j < 4 ? "NSE" : "BSE") + "," + name + "," + (j + 1),
          )
          .join("\n"),
      );
    if (url.pathname.endsWith("/expiries"))
      return Response.json({ status: "success", data: ["2026-12-31"] });
    if (url.pathname.endsWith("/option-chain")) {
      expect(url.searchParams.get("exchange")).toBe("BSE");
      expect(url.searchParams.get("underlying-scrip")).toBe("6");
      const leg = (id: number, delta: number) => ({
        security_id: String(id),
        trading_symbol: "BANKEXTEST" + id,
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
          strikes: { "160": { ce: leg(61, 0.5), pe: leg(62, -0.5) } },
        },
      });
    }
    const ids = url.searchParams.get("scrip-codes")!.split(",");
    return Response.json({
      success: true,
      data: Object.fromEntries(
        ids.map((id) => [
          id,
          {
            candles: bars.map((b) => ({
              ts: b.time,
              o: b.open,
              h: b.high,
              l: b.low,
              c: b.close,
              v: b.time >= open + 55 * 60 ? 200 : 100,
            })),
          },
        ]),
      ),
    });
  });
  vi.stubGlobal("fetch", fetcher);
  const { scanner, action, notify } = setup(c);
  await scanner.command({ type: "indexConnect", token: "test" });
  await settle();
  await action("start");
  await vi.waitFor(
    () => expect(scanner.snapshot().dailyTrade?.index).toBe("BANKEX"),
    { timeout: 4000 },
  );
  await settle();
  expect(scanner.snapshot().history).toHaveLength(6);
  expect(notify).toHaveBeenCalledTimes(1);
  expect(notify.mock.calls[0]![0].index).toBe("BANKEX");
  expect(notify.mock.calls[0]![0].evidence).toContain("ATM liquidity +15");
  expect(notify.mock.calls[0]![0].evidence).not.toContain("Volume +15");
  expect(scanner.snapshot().config.chart).toBe(indices[0]);
  await scanner.command({
    type: "indexSettings",
    config: { ...c, chart: "BANKEX" },
  });
  await settle();
  await scanner.tick(now + 3);
  expect(scanner.snapshot().rows.every((r) => r.analyzed === now + 3)).toBe(
    true,
  );
  await action("pause");
  await scanner.tick(now + 6);
  expect(scanner.snapshot().state).toBe("Paused");
  expect(scanner.snapshot().bars).toHaveLength(12);
  expect(scanner.snapshot().rows[0]?.analyzed).toBe(now + 3);
  await action("resume");
  await settle();
  expect(notify).toHaveBeenCalledTimes(1);
  await action("stop");
  expect(scanner.snapshot().bars).toHaveLength(12);
  expect(
    fetcher.mock.calls.filter(([url]) => url.pathname.includes("historical")),
  ).toHaveLength(2);
  expect(scanner.snapshot().socket).toMatch(/^Disconnected/);
});
it("shares one quote connection and keeps active chart and watchlist ticking while paused", () => {
  const c = mapped();
  c.mode = modes[2];
  c.watch = ["BANKEX"];
  const fake = Object.assign(new EventEmitter(), {
    readyState: 1,
    send: vi.fn(),
    terminate: vi.fn(),
  });
  const create = vi.fn(() => fake);
  const stream = new Stream(create);
  stream.sync("token", c, instruments(c, true), now);
  stream.sync("token", c, instruments(c, true), now);
  expect(JSON.parse(fake.send.mock.calls[0]![0]).instruments).toHaveLength(6);
  stream.sync("token", c, instruments(c, false), now);
  expect(JSON.parse(fake.send.mock.calls[1]![0])).toMatchObject({
    action: "unsubscribe",
    instruments: ["NIDX:12", "NIDX:13", "NIDX:14", "BIDX:15"],
  });
  for (const price of [103, 104])
    stream.receive(
      {
        mode: "quote",
        instrument: "11",
        timestamp: now * 1000 + price,
        data: { close: price },
      },
      now * 1000 + 500,
    );
  expect(stream.ticks.get("NIFTY 50")?.price).toBe(104);
  expect(stream.developing.get("NIFTY 50")).toMatchObject({
    open: 103,
    high: 104,
    low: 103,
    close: 104,
  });
  expect(create).toHaveBeenCalledOnce();
  stream.close();
});
it("fails closed for unsupported IDs, data gaps, invalid or unfinished bars and unmet conditions", async () => {
  const c = mapped();
  const i = indices[0];
  c.byIndex[i].rest = "2";
  expect(mapping(c, i, "rest")).toBeUndefined();
  const { scanner, action } = setup(config());
  await action("analyze");
  await settle();
  expect(scanner.snapshot().rows[0]?.status).toBe("Disconnected");
  expect(scanner.snapshot().history).toEqual([]);
  expect(clean(bars, now - 10)).toHaveLength(59);
  expect(() => parseHistory(csv + "\n1,1,1,1,1", now)).toThrow();
  expect(aggregate(bars.slice(1), 5)).toHaveLength(11);
  const o = c.byIndex[i];
  expect(analyze(i, bars.slice(1), o, false).signals).toEqual([]);
  expect(analyze(i, bars, { ...o, strategies: [] }, false).signals).toEqual([]);
  expect(
    analyze(i, bars, { ...o, target: "Points", targetPoints: 1 }, false)
      .signals,
  ).toEqual([]);
  expect(inSession(open, o)).toBe(true);
  expect(inSession(open + 6300, o)).toBe(false);
});
it("coalesces concurrent history calls and batches six codes within the five-code limit", async () => {
  vi.useRealTimers();
  const fetcher = vi.fn(async () => Response.json({ success: true, data: {} }));
  const feed = new HistoryFeed(fetcher);
  const ids = indices.map((_, i) => "NIDX_" + i);
  await Promise.all([feed.read("key", ids, now), feed.read("key", ids, now)]);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("scheduled mode respects each session and manual runs stay silent", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now * 1000);
  const c = config();
  c.mode = modes[1];
  c.multiple = ["BANKEX", "SENSEX"];
  c.execution = executions[2];
  c.byIndex.BANKEX.start = "10:30";
  const { scanner, action, notify } = setup(c);
  await action("start");
  await settle();
  const rows = scanner.snapshot().rows;
  expect(rows.find((r) => r.index === "BANKEX")?.status).toBe("Market Closed");
  expect(rows.find((r) => r.index === "SENSEX")?.status).toBe("Disconnected");
  await action("pause");
  for (const index of c.multiple)
    await scanner.command({ type: "indexImport", index, csv });
  await action("analyze");
  await settle();
  expect(
    scanner
      .snapshot()
      .history.map((s) => s.index)
      .sort(),
  ).toEqual(["BANKEX", "SENSEX"]);
  expect(scanner.snapshot().state).toBe("Paused");
  expect(notify).not.toHaveBeenCalled();
});
it("does not reuse a quote for ambiguous exchange tokens or unsupported instruments", () => {
  const c = mapped();
  c.byIndex.BANKEX.stream = "11";
  const fake = Object.assign(new EventEmitter(), {
    readyState: 1,
    send: vi.fn(),
    terminate: vi.fn(),
  });
  const stream = new Stream(() => fake);
  stream.sync("token", c, ["NIFTY 50", "BANKEX"], now);
  for (const instrument of ["11", "NIDX:99"])
    stream.receive(
      {
        mode: "quote",
        instrument,
        timestamp: now * 1000,
        data: { close: 101 },
      },
      now * 1000,
    );
  expect(stream.ticks.size).toBe(0);
  stream.close();
});

it("backs off after disconnect, resubscribes once and ignores detached socket events", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now * 1000);
  const socket = () =>
    Object.assign(new EventEmitter(), {
      readyState: 1,
      send: vi.fn(),
      terminate: vi.fn(),
    });
  const first = socket(),
    second = socket();
  const create = vi.fn().mockReturnValueOnce(first).mockReturnValue(second);
  const stream = new Stream(create);
  const c = mapped();
  const sync = (t: number) => stream.sync("fixture", c, ["NIFTY 50"], t);
  const message = JSON.stringify({
    mode: "quote",
    instrument: "NIDX:11",
    timestamp: now * 1000,
    data: { close: 101 },
  });
  sync(now);
  first.emit("message", message);
  expect(stream.ticks.size).toBe(1);
  first.emit("close");
  expect(stream.status).toBe("Disconnected");
  expect(stream.ticks.size + stream.developing.size).toBe(0);
  sync(now + 1);
  expect(create).toHaveBeenCalledOnce();
  sync(now + 2);
  sync(now + 3);
  expect(second.send).toHaveBeenCalledOnce();
  first.emit("message", message);
  first.emit("error", new Error("late"));
  expect(stream.status).toBe("Connected");
  expect(stream.ticks.size).toBe(0);
  second.emit("message", message);
  expect(stream.ticks.get("NIFTY 50")?.price).toBe(101);
  stream.close();
});
