import { IndexScanner } from "../src/main/indices/scanner";
import { defaults } from "../src/shared/indices";
import { it, expect, vi } from "vitest";
import {
  OptionService,
  parseChain,
  underlying,
} from "../src/main/indices/chain";
import { HistoryFeed } from "../src/main/indices/feed";
import {
  sensitivity,
  metrics,
  nearest,
  pickStrike,
  selectPair,
} from "../src/shared/chain";
import { commandSchema } from "../src/shared/schemas/ipc";
import { AlgoSession, algoModes } from "../src/shared/algo";
import { initialPremium, type PremiumBar } from "../src/shared/premium";

const expiry = "2025-01-02",
  open = Date.parse(expiry + "T09:15:00+05:30") / 1000;
const leg = (id: number) => ({
  security_id: String(id),
  trading_symbol: "OPT" + id,
  last_price: 101,
  oi: id * 10,
  previous_oi: 15,
  volume: 100 * id,
  iv: 12.4,
  greeks: { delta: 0.44, theta: -1, vega: 2.3, gamma: 0.004 },
});
const raw = () => ({
  status: "success",
  data: {
    expiry,
    underlying_ltp: 24012,
    strikes: {
      "24050": { ce: leg(5), pe: leg(6) },
      "23950": { ce: leg(1), pe: leg(2) },
      "24000": { ce: leg(3), pe: leg(4) },
    },
  },
});
const chain = () => parseChain(raw(), "NIFTY 50", expiry, [expiry], open);
it("selects the nearest listed contracts and both ITM sides without mixing spot and candle prices", () => {
  const c = chain();
  expect(c.rows.map((r) => r.strike)).toEqual([23950, 24000, 24050]);
  expect(nearest(c.rows, 24025).strike).toBe(24050);
  expect(pickStrike(c.rows, c.spot, "CE", true)?.strike).toBe(23950);
  expect(pickStrike(c.rows, c.spot, "PE", true)?.strike).toBe(24050);
  expect(selectPair(c, 24012, 50, true)).toMatchObject({
    CE: { strike: 23950, id: "1" },
    PE: { strike: 24050, id: "6" },
  });
  expect(selectPair(c, 24040, 50, false).PE.id).toBe("6");
  expect(() => selectPair(c, 24040, 50, true)).toThrow(/Missing/);
});
it("computes chain analytics without turning absent fields into zero", () => {
  const c = chain();
  expect(c.rows[0]!.CE).toMatchObject({
    change: -5,
    volume: 100,
    iv: 12.4,
    theta: -1,
    delta: 0.44,
    vega: 2.3,
    gamma: 0.004,
  });
  expect(metrics(c.rows)).toMatchObject({
    CE: { oi: 90, change: 45, volume: 900, peak: 24050 },
    PE: { oi: 120 },
    pcr: 120 / 90,
  });
  c.rows[0]!.CE = undefined;
  expect(metrics(c.rows).pcr).toBeUndefined();
  expect(metrics(c.rows).CE.volume).toBeUndefined();
  expect(() => selectPair(c, c.spot, 50, true)).toThrow();
});
it("rejects wrong expiries, duplicate IDs, unknown symbols and unsafe requests", () => {
  const data = raw();
  data.data.strikes["24050"].ce = leg(1);
  expect(() => parseChain(data, "NIFTY 50", expiry, [expiry], open)).toThrow(
    /Ambiguous/,
  );
  expect(() =>
    parseChain(raw(), "NIFTY 50", "2025-01-03", [expiry], open),
  ).toThrow(/expiry/);
  expect(underlying("NSE,NIFTY BANK,9\nBSE,NIFTY BANK,10", "BANK NIFTY")).toBe(
    "9",
  );
  expect(underlying("BSE,BSE SENSEX,99", "SENSEX")).toBe("99");
  expect(() => underlying("NSE,NIFTY BANK,13", "BANKEX")).toThrow();
  expect(
    commandSchema.safeParse({
      type: "optionChain",
      index: "NIFTY 50",
      side: "CE",
      itm: false,
      expiry: "2025-02-30",
    }).success,
  ).toBe(false);
});
it("shares chain requests, chooses the earliest active expiry and fetches only the selected contract's candles", async () => {
  const fetcher = vi.fn(async (url: URL) =>
    url.pathname.endsWith("/instruments")
      ? new Response("NSE,NIFTY 50,40000001")
      : url.pathname.endsWith("expiries")
        ? Response.json({
            status: "success",
            data: ["2025-02-01", "2024-12-19", expiry],
          })
        : Response.json(raw()),
  );
  const service = new OptionService(async (input) =>
    fetcher(new URL(String(input))),
  );
  const feed = new HistoryFeed();
  const read = vi
    .spyOn(feed, "read")
    .mockResolvedValue(
      new Map([
        ["NFO_6", [{ time: open, open: 101, high: 103, low: 99, close: 102 }]],
      ]),
    );
  const q = {
    type: "optionChain",
    index: "NIFTY 50",
    side: "PE",
    itm: true,
  } as const;
  const [v] = await Promise.all([
    service.view("demo", q, open + 600, feed),
    service.view("demo", q, open + 600, feed),
  ]);
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(read).toHaveBeenCalledOnce();
  expect(fetcher.mock.calls[2]![0].searchParams.get("underlying-scrip")).toBe(
    "40000001",
  );
  expect(v.chain.expiry).toBe(expiry);
  expect(v.selected.strike).toBe(24050);
  expect(v.bars[0]?.close).toBe(102);
  await expect(service.chain("", "NIFTY 50", undefined, open)).rejects.toThrow(
    /Connect/,
  );
});
it("keeps the traded strike after spot moves and draws only known candles", () => {
  const s = new AlgoSession(
    algoModes[2],
    { ...initialPremium, lotSize: 75 },
    expiry,
    true,
  );
  const rows: PremiumBar[] = [];
  for (let j = 0; j < 12; j++) {
    const time = open + j * 60;
    rows.push({
      time,
      side: "INDEX",
      open: 24000,
      close: j < 5 ? 24012 : 24045,
      high: 24050,
      low: 23999,
    });
    rows.push({
      time,
      side: "CE",
      expiry,
      strike: 24000,
      open: 100,
      high: j === 5 ? 103 : j === 10 ? 110 : 101,
      low: 99,
      close: j === 5 ? 102 : 100,
    });
  }
  s.ingest(rows, true);
  s.advance(open + 360, open + 362);
  expect(s.chartBars()).toHaveLength(6);
  expect(s.view.signal?.strike).toBe(24000);
  s.ingest(
    [
      {
        side: "CE",
        expiry,
        strike: 24050,
        time: open + 600,
        open: 100,
        close: 95,
        high: 101,
        low: 94,
      },
    ],
    true,
  );
  s.advance(open + 660, open + 662);
  expect(s.view.trade).toMatchObject({ strike: 24000, status: "T2" });
  expect(s.chartBars()).toHaveLength(11);
});
it("shows only sensitivities supported by the supplied Greeks", () => {
  const v = chain().rows[0]!.CE!;
  expect(sensitivity(v, 10, 1, 1)).toBeCloseTo(5.9);
  expect(sensitivity({ ...v, vega: undefined }, 10, 1, 0)).toBeUndefined();
  expect(sensitivity({ ...v, vega: undefined }, 10, 0, 0)).toBeCloseTo(4.6);
});
it("routes automatic NIFTY history by the completed index close and invalidates access on disconnect", async () => {
  const requests: string[] = [];
  const remote = vi.fn(async (url: URL) => {
    requests.push(url.pathname);
    if (url.pathname.endsWith("/instruments"))
      return new Response("NSE,NIFTY 50,13");
    if (url.pathname.endsWith("expiries"))
      return Response.json({ status: "success", data: [expiry] });
    if (url.pathname.endsWith("option-chain")) return Response.json(raw());
    const ids = url.searchParams.get("scrip-codes")!.split(",");
    const data = Object.fromEntries(
      ids.map((id) => {
        const v = id.startsWith("NIDX") ? 24040 : 101;
        return [
          id,
          {
            candles: Array.from({ length: 6 }, (_, j) => ({
              ts: open + j * 60,
              o: v - 1,
              h: v + 1,
              l: v - 2,
              c: v,
            })),
          },
        ];
      }),
    );
    return Response.json({ success: true, data });
  });
  vi.stubGlobal("fetch", remote);
  const c = structuredClone(defaults);
  const scanner = new IndexScanner(c, vi.fn(), async () => {});
  try {
    await scanner.command({ type: "indexConnect", token: "test-only" });
    c.byIndex["NIFTY 50"].rest = "13";
    const r = await scanner.autoPremium(
      { type: "autoPremium", index: "NIFTY 50", step: 50, itm: false },
      open + 367,
    );
    expect(r.autoPair).toMatchObject({
      CE: { id: "5", strike: 24050 },
      PE: { id: "6", strike: 24050 },
    });
    expect(r.premium).toHaveLength(18);
    expect(
      remote.mock.calls.some(
        ([url]) => url.searchParams.get("scrip-codes") === "NFO_5,NFO_6",
      ),
    ).toBe(true);
    expect(requests.every((p) => p.startsWith("/market/"))).toBe(true);
    await scanner.command({ type: "indexAction", action: "disconnect" });
    await expect(
      scanner.optionChain(
        { type: "optionChain", index: "NIFTY 50", side: "CE", itm: false },
        open + 369,
      ),
    ).rejects.toThrow(/Connect/);
  } finally {
    scanner.dispose();
    vi.unstubAllGlobals();
  }
});
