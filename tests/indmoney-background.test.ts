import { expect, it, vi } from "vitest";
import {
  checkFill,
  metrics,
  risks,
  signals,
} from "../scripts/indmoney-analysis";
import { Broker, pastedToken } from "../scripts/indmoney-api";
import {
  dateOpen,
  type BacktestTrade,
} from "../src/shared/research/toolbar-backtest";

it("keeps a full 25-case cost-free matrix and three sensitivity cases", () => {
  expect(
    new Set(
      risks
        .filter((r) => !r.roundTripFee && !r.slippagePerSide)
        .map((r) => [r.rewardRisk, r.premiumStopPoints].join("/")),
    ).size,
  ).toEqual(25);
  expect(risks).toHaveLength(28);
  expect(signals(new Map(), dateOpen("2026-12-18"), 5)).toEqual([]);
});
it("excludes unresolved rows and suppresses portfolio path metrics on overlap", () => {
  const s: BacktestTrade = {
    entry: 100,
    stop: 90,
    target: 120,
    strategy: "Big Bar",
    side: 1,
    confirmed: 60,
    barTime: 120,
    outcome: "target",
    points: 20,
  };
  expect(
    metrics(
      [
        s,
        { ...s, confirmed: 120, outcome: "stop", points: -10 },
        { ...s, outcome: "ambiguous", points: undefined },
      ],
      false,
    ),
  ).toMatchObject({
    resolved: 2,
    ambiguous: 1,
    winPct: 50,
    profitFactor: 2,
    expectancy: 5,
    averageRealizedR: 0.5,
    maxDrawdown: null,
    consecutiveLosses: null,
    netINR: null,
  });
});
it("checks the first actual price crossing and one-lot INR independently", () => {
  const time = dateOpen("2026-12-18") + 300;
  const trade = {
    strategy: "Big Bar",
    confirmed: time,
    entryTime: time,
    side: 1,
    optionSide: "CE",
    contract: {
      symbol: "NIFTY26DEC2225000CE",
      strike: 25000,
      expiry: "2026-12-22",
      expired: false,
      lotSize: 65,
      side: "CE",
    },
    quantity: 65,
    entry: 100,
    stop: 90,
    target: 120,
    exit: 120,
    barTime: time,
    outcome: "target",
    points: 20,
    netInr: 1300,
  } as const;
  const bar = { time, open: 100, high: 121, low: 99, close: 119 };
  expect(checkFill(trade, [bar])).toBe(true);
  expect(checkFill({ ...trade, netInr: 1500 }, [bar])).toBe(false);
  expect(checkFill(trade, [{ ...bar, low: 89 }])).toBe(false);
});
it("rejects embedded header breaks before sending and never reports their contents", async () => {
  const request = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error());
  try {
    const broker = new Broker("fixture\nprivate");
    await broker.authenticate();
    expect(request).not.toHaveBeenCalled();
    expect(broker.rows[0]?.reason).toContain("one line");
    expect(JSON.stringify(broker.rows)).not.toContain("private");
  } finally {
    request.mockRestore();
  }
});
it("retains only allowlisted transport failure codes", async () => {
  const request = vi.spyOn(globalThis, "fetch").mockRejectedValue(
    new TypeError("private", {
      cause: { code: "ENOTFOUND", message: "private" },
    }),
  );
  try {
    const broker = new Broker("fixture");
    await broker.authenticate();
    expect(broker.rows[0]?.reason).toContain("ENOTFOUND");
    expect(broker.rows[0]?.http).toBe(0);
    expect(JSON.stringify(broker.rows)).not.toContain("private");
  } finally {
    request.mockRestore();
  }
});
it("undoes wrapped JWT paste formatting without merging arbitrary credentials", () => {
  expect(pastedToken("  eyJabc.\r\n def.ghi  ")).toBe("eyJabc.def.ghi");
  expect(pastedToken("  plain  ")).toBe("plain");
  expect(pastedToken("Bearer eyJabc.def.ghi")).toContain(" ");
  expect(pastedToken("eyJabc.def.ghi eyJabc.def.ghi")).toContain(" ");
  expect(pastedToken("two values")).toContain(" ");
});
it("offline discovery cannot make a network call", async () => {
  const request = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error());
  try {
    const b = new Broker("");
    await b.probe(dateOpen("2026-12-18"), "2026-12-19");
    expect(b.rows.every((r) => r.status === "NOT TESTED")).toBe(true);
    expect(request).not.toHaveBeenCalled();
  } finally {
    request.mockRestore();
  }
});
