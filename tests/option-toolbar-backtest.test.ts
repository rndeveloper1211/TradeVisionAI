import { describe, expect, it, vi } from "vitest";
import {
  defaultBacktestRisk as risk,
  backtestRiskSchema,
} from "../src/shared/research/backtest-risk";
import {
  replayPremiumTrade,
  premiumReport,
  type HistoricalContract,
} from "../src/shared/research/option-backtest";
import {
  dateOpen,
  summarizeTrades,
  type BacktestTrade,
  type BacktestReport,
} from "../src/shared/research/toolbar-backtest";
import {
  HistoricalOptionService,
  expiredExpiryWindows,
  validateOptionContracts,
  chooseHistoricalContract,
} from "../src/main/indices/historical-options";
import { settingsSchema, defaults } from "../src/shared/schemas/settings";
import { commandSchema } from "../src/shared/schemas/ipc";
import { saveBacktestRun } from "../src/main/storage/backtest-reports";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const day = "2025-01-02",
  open = dateOpen(day),
  confirmed = open + 15 * 60,
  expiry = "2025-01-09";
const signal: BacktestTrade = {
  strategy: "15m ORB",
  confirmed,
  side: 1,
  signalSpot: 25050,
  entry: 25050,
  stop: 25040,
  target: 25070,
  outcome: "target",
  points: 20,
};
const contract: HistoricalContract = {
  symbol: "NIFTY25JAN0925050CE",
  expiry,
  strike: 25050,
  side: "CE",
  lotSize: 75,
  expired: true,
};
const bar = (i: number, o: number, h: number, l: number, c: number) => ({
  time: confirmed + i * 60,
  open: o,
  high: h,
  low: l,
  close: c,
});
const spot: BacktestReport = {
  symbol: "1_99926000",
  instrument: "NIFTY",
  resolution: "5",
  from: day,
  to: day,
  coverage: [{ date: day, status: "verified" }],
  trades: [signal],
  stats: summarizeTrades([signal], ["orb"]),
  markers: 0,
};
const contractRow = {
  trading_symbol: contract.symbol,
  expiry,
  strike_price: 25050,
  option_type: "CE" as const,
  lot_size: 75,
};
const response = (value: unknown) =>
  new Response(JSON.stringify(value), { status: 200 });
const candles = (rows: ReturnType<typeof bar>[]) => ({
  candles: rows.map((b) => ({
    ts: b.time,
    o: b.open,
    h: b.high,
    l: b.low,
    c: b.close,
    v: 10,
  })),
});
describe("premium replay risk and data integrity", () => {
  it("defaults to 1:2, preserves old settings and rejects invalid risk/cost settings", () => {
    const old: Partial<typeof defaults> = { ...defaults };
    delete old.backtestRisk;
    expect(settingsSchema.parse(old).backtestRisk).toEqual(risk);
    expect(risk.rewardRisk).toBe(2);
    expect(
      backtestRiskSchema.safeParse({ ...risk, rewardRisk: 0 }).success,
    ).toBe(false);
    expect(
      backtestRiskSchema.safeParse({ ...risk, slippagePerSide: 10 }).success,
    ).toBe(false);
    expect(
      commandSchema.safeParse({
        type: "chartBacktest",
        from: day,
        to: day,
        layers: ["orb"],
        draw: false,
        mode: "option-premium",
        risk: { ...risk, rewardRisk: 3 },
      }).success,
    ).toBe(true);
  });
  it("uses actual premium entry and independent premium risk, not index points", () => {
    const result = replayPremiumTrade(
      signal,
      contract,
      [bar(0, 120, 135, 115, 132), bar(1, 132, 142, 129, 140)],
      risk,
    );
    expect(result).toMatchObject({
      optionSide: "CE",
      entry: 120,
      stop: 110,
      target: 140,
      outcome: "target",
      points: 20,
      quantity: 75,
      riskInr: 750,
      netInr: 1500,
      entryTime: confirmed,
    });
  });
  it("buys PE for a bearish signal with a configurable ratio, actual lots, and costs", () => {
    const result = replayPremiumTrade(
      { ...signal, side: -1 },
      { ...contract, side: "PE", symbol: contract.symbol.replace("CE", "PE") },
      [bar(0, 120, 131, 118, 130), bar(1, 130, 156, 129, 155)],
      { ...risk, rewardRisk: 3, lots: 2, slippagePerSide: 1, roundTripFee: 20 },
    );
    expect(result).toMatchObject({
      optionSide: "PE",
      entry: 121,
      stop: 111,
      target: 151,
      outcome: "target",
      exit: 150,
      points: 29,
      quantity: 150,
      netInr: 4330,
    });
  });
  it("keeps gap-through-stop loss and excludes ambiguous dual hits", () => {
    expect(
      replayPremiumTrade(
        signal,
        contract,
        [bar(0, 120, 125, 115, 121), bar(1, 95, 100, 92, 96)],
        risk,
      ),
    ).toMatchObject({ outcome: "stop", exit: 95, points: -25 });
    const dual = replayPremiumTrade(
      signal,
      contract,
      [bar(0, 120, 145, 105, 130)],
      risk,
    );
    expect(dual.outcome).toBe("ambiguous");
    expect(dual.netInr).toBeUndefined();
    expect(
      premiumReport(spot.coverage, [dual], ["orb"], risk).stats[0]?.netInr,
    ).toBeNull();
  });
  it("withholds missing entry/gap data, duplicates, wrong side, expired-before-signal and impossible stop", () => {
    expect(
      replayPremiumTrade(signal, contract, [bar(1, 120, 141, 117, 140)], risk)
        .outcome,
    ).toBe("unavailable");
    expect(
      replayPremiumTrade(
        signal,
        contract,
        [bar(0, 120, 130, 115, 125), bar(2, 125, 145, 120, 140)],
        risk,
      ).outcome,
    ).toBe("unavailable");
    expect(
      replayPremiumTrade(
        signal,
        contract,
        [bar(0, 120, 141, 118, 140), bar(0, 120, 141, 118, 140)],
        risk,
      ).outcome,
    ).toBe("unavailable");
    expect(
      replayPremiumTrade(
        signal,
        { ...contract, side: "PE" },
        [bar(0, 120, 141, 118, 140)],
        risk,
      ).outcome,
    ).toBe("unavailable");
    expect(
      replayPremiumTrade(
        signal,
        { ...contract, expiry: "2025-01-01" },
        [bar(0, 120, 141, 118, 140)],
        risk,
      ).outcome,
    ).toBe("unavailable");
    expect(
      replayPremiumTrade(signal, contract, [bar(0, 8, 30, 5, 20)], risk)
        .outcome,
    ).toBe("no-entry");
  });
  it("does not select neighboring or future premium data when the broker catalog is invalid", () => {
    expect(() =>
      validateOptionContracts(
        [{ ...contractRow, trading_symbol: "BANKNIFTY25JAN0925050CE" }],
        "NIFTY 50",
        expiry,
        true,
      ),
    ).toThrow();
    expect(() =>
      validateOptionContracts(
        [contractRow, contractRow],
        "NIFTY 50",
        expiry,
        true,
      ),
    ).toThrow();
    expect(() =>
      validateOptionContracts([contractRow], "NIFTY 50", expiry, false),
    ).toThrow();
    expect(
      chooseHistoricalContract([contract], { ...signal, signalSpot: 99999 }),
    ).toBeUndefined();
  });
});
describe("real API request contract (mock transport only)", () => {
  it("bounds expired expiry discovery to the historical period and provider one-year window", () => {
    expect(
      expiredExpiryWindows("2025-01-02", "2025-01-02", "2026-12-19"),
    ).toEqual([{ expiry_from: "2024-11-18", expiry_to: "2025-02-16" }]);
    const windows = expiredExpiryWindows(
      "2025-01-01",
      "2025-12-31",
      "2026-12-19",
    );
    expect(windows.length).toBe(2);
    expect(windows.at(-1)?.expiry_to).toBe("2026-02-14");
    for (const { expiry_from, expiry_to } of windows) {
      expect(
        Date.parse(expiry_to) - Date.parse(expiry_from),
      ).toBeLessThanOrEqual(364 * 86400000);
    }
    expect(windows[1]!.expiry_from < windows[0]!.expiry_to).toBe(true);
  });
  it("discovers past expiry, fetches the returned trading symbol (not today's numeric ID), and deduplicates same contract/day", async () => {
    const request = vi.fn(async (url: URL, init: RequestInit) => {
      expect(init.headers).toEqual({ Authorization: "test-token" });
      if (url.pathname.endsWith("expired/expiries"))
        return response({ status: "success", data: [expiry, "2025-01-16"] });
      if (url.pathname.endsWith("expired/contracts")) {
        expect(url.searchParams.get("expiry")).toBe(expiry);
        return response({ status: "success", data: [contractRow] });
      }
      expect(url.pathname).toBe("/market/historical/expired/1minute");
      expect(url.searchParams.get("trading-symbols")).toBe(contract.symbol);
      expect(url.searchParams.get("scrip-codes")).toBeNull();
      expect(url.searchParams.get("start_time")).toBe(String(open * 1000));
      expect(url.searchParams.get("end_time")).toBe(
        String((open + 22500) * 1000),
      );
      return response({
        success: true,
        data: { [contract.symbol]: candles([bar(0, 120, 141, 118, 140)]) },
      });
    });
    const input = {
      ...spot,
      trades: [signal, { ...signal, strategy: "Big Bar" }],
    };
    const result = await new HistoricalOptionService(
      request as typeof fetch,
    ).run(
      "test-token",
      "NIFTY 50",
      input,
      risk,
      ["orb", "bigbar"],
      dateOpen("2025-02-01"),
    );
    expect(result.trades.map((t) => t.points)).toEqual([20, 20]);
    expect(request).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(result)).not.toContain("test-token");
  });
  it("uses current contract ID and BFO segment only for broker-confirmed nonexpired contracts", async () => {
    const s = { ...signal, signalSpot: 81000 };
    const live = {
      trading_symbol: "SENSEX25JAN0981000CE",
      expiry,
      strike_price: 81000,
      option_type: "CE",
      lot_size: 20,
      security_id: "999",
    };
    const request = vi.fn(async (url: URL) => {
      if (url.pathname.endsWith("expired/expiries"))
        return response({ status: "success", data: ["2024-12-26"] });
      if (url.pathname.endsWith("instruments/expiries"))
        return response({ status: "success", data: [expiry] });
      if (url.pathname.endsWith("instruments/search"))
        return response({
          status: "success",
          data: { count: 1, page: 1, page_size: 100, instruments: [live] },
        });
      expect(url.pathname).toBe("/market/historical/1minute");
      expect(url.searchParams.get("scrip-codes")).toBe("BFO_999");
      return response({
        success: true,
        data: { BFO_999: candles([bar(0, 120, 141, 118, 140)]) },
      });
    });
    const result = await new HistoricalOptionService(
      request as typeof fetch,
    ).run(
      "token",
      "SENSEX",
      { ...spot, trades: [s] },
      risk,
      ["orb"],
      dateOpen("2025-01-03"),
    );
    expect(result.trades[0]).toMatchObject({
      contract: { symbol: live.trading_symbol, lotSize: 20, expired: false },
      netInr: 400,
    });
    expect(request).toHaveBeenCalledTimes(4);
  });
  it("does not use wrong response keys or fallback to index P&L; disconnected runs make no requests", async () => {
    const request = vi.fn(async (url: URL) => {
      if (url.pathname.endsWith("expired/expiries"))
        return response({ status: "success", data: [expiry] });
      if (url.pathname.endsWith("expired/contracts"))
        return response({ status: "success", data: [contractRow] });
      return response({
        success: true,
        data: { WRONG: candles([bar(0, 120, 141, 118, 140)]) },
      });
    });
    const service = new HistoricalOptionService(request as typeof fetch);
    const disconnected = await service.run(
      "",
      "NIFTY 50",
      spot,
      risk,
      ["orb"],
      dateOpen("2025-02-01"),
    );
    expect(disconnected.issue).toContain("Connect INDstocks");
    expect(request).not.toHaveBeenCalled();
    const result = await service.run(
      "token",
      "NIFTY 50",
      spot,
      risk,
      ["orb"],
      dateOpen("2025-02-01"),
    );
    expect(result.trades[0]?.outcome).toBe("unavailable");
    expect(result.stats[0]?.netInr).toBeNull();
    expect(result.coverage[0]?.status).toBe("incomplete");
  });
  it("discards results when the authenticated session changes", async () => {
    let valid = true;
    const request = vi.fn(async () => {
      valid = false;
      return response({ status: "success", data: [expiry] });
    });
    await expect(
      new HistoricalOptionService(request as typeof fetch).run(
        "token",
        "NIFTY 50",
        spot,
        risk,
        ["orb"],
        dateOpen("2025-02-01"),
        () => valid,
      ),
    ).rejects.toThrow(/session changed/i);
    expect(request).toHaveBeenCalledOnce();
  });
});
it("exports option units and actual contract metadata, never the underlying index settlement", async () => {
  const dir = await mkdtemp(join(tmpdir(), "option-backtest-test-"));
  try {
    const premium = premiumReport(
      spot.coverage,
      [
        replayPremiumTrade(
          signal,
          contract,
          [bar(0, 120, 141, 118, 140)],
          risk,
        ),
      ],
      ["orb"],
      risk,
    );
    const files = await saveBacktestRun(dir, {
      request: {
        type: "chartBacktest",
        from: day,
        to: day,
        layers: ["orb"],
        mode: "option-premium",
        draw: false,
        risk,
      },
      started: open * 1000,
      finished: (open + 10) * 1000,
      report: { ...spot, premium },
      trace: [],
    });
    expect(files.status).toBe("COMPLETE");
    const rows = await readFile(files.trades!, "utf8");
    expect(rows).toContain('"Option premium"');
    expect(rows).toContain('"NIFTY25JAN0925050CE"');
    expect(rows).toContain(',120,110,140,2,750,"TARGET HIT"');
    const summary = await readFile(files.summary!, "utf8");
    expect(summary).toContain('"Net premium points"');
    expect(summary).toContain('"Net INR after configured costs"');
    const missing = premiumReport(
      spot.coverage,
      [
        {
          ...premium.trades[0]!,
          outcome: "unavailable",
          points: undefined,
          netInr: undefined,
        },
      ],
      ["orb"],
      risk,
    );
    const unavailable = await saveBacktestRun(dir, {
      request: {
        type: "chartBacktest",
        from: day,
        to: day,
        layers: ["orb"],
        mode: "option-premium",
        draw: false,
        risk,
      },
      started: open * 1000,
      finished: (open + 10) * 1000,
      report: { ...spot, premium: missing },
      trace: [],
    });
    expect(unavailable.status).toBe("NO_VERIFIED_DATA");
    expect(unavailable.summary).toBeUndefined();
    expect(await readFile(unavailable.trades!, "utf8")).toContain(
      "DATA MISSING",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
