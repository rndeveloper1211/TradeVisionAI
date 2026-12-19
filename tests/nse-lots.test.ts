import { expect, it, vi } from "vitest";
import { archiveCsv, parseNiftyLots } from "../src/main/indices/nse-lots";
import {
  catalog,
  chooseHistoricalContract,
} from "../src/main/indices/historical-options";
import type { BacktestTrade } from "../src/shared/research/toolbar-backtest";

const day = "2026-12-15";
const header =
  "TradDt,BizDt,Sgmt,Src,FinInstrmTp,TckrSymb,XpryDt,FininstrmActlXpryDt,StrkPric,OptnTp,NewBrdLotQty";
const row = [
  day,
  day,
  "FO",
  "NSE",
  "IDO",
  "NIFTY",
  day,
  day,
  "25850.00",
  "CE",
  65,
].join(",");
const call = (strike: number) => ({
  trading_symbol: "NIFTY26DEC15" + strike + "CE",
  strike_price: strike,
  expiry: day,
  option_type: "CE",
  instrument_type: "OPTIDX",
});
it("matches only the exact expiry-day NSE option lot and rejects duplicates or invalid ZIPs", () => {
  const archive = parseNiftyLots(
    [
      header,
      row,
      row.replace("NIFTY", "BANKNIFTY"),
      row.replace("25850.00", "25900").replace("CE", "PE"),
    ].join("\n"),
    day,
  );
  expect([...archive.lots]).toEqual([
    ["25850CE", 65],
    ["25900PE", 65],
  ]);
  for (const bad of [
    row + "\n" + row,
    row.replace("65", "0"),
    row.replace("NSE", "BSE"),
    row.replace(day, "2026-12-14"),
  ])
    expect(() => parseNiftyLots(header + "\n" + bad, day)).toThrow();
  expect(() => archiveCsv(Buffer.alloc(80), day)).toThrow();
});
it("recovers absent lots only for exact NSE matches, preserving ATM across holes", async () => {
  const read = vi.fn(async () => ({
    rows: 2,
    lots: new Map([
      ["25850CE", 65],
      ["25950CE", 65],
    ]),
  }));
  const chain = await catalog(
    async () => ({
      status: "success",
      data: [call(25850), call(25900), call(25950)],
    }),
    "NIFTY 50",
    day,
    true,
    undefined,
    read,
  );
  const signal = (spot: number) =>
    ({
      strategy: "Big Bar",
      side: 1,
      confirmed: 1,
      signalSpot: spot,
      entry: 100,
      stop: 90,
      target: 120,
      outcome: "unavailable",
    }) as BacktestTrade;
  expect(read).toHaveBeenCalledWith(day);
  expect(chooseHistoricalContract(chain, signal(25851))).toMatchObject({
    lotSize: 65,
    lotSource: "NSE expiry bhavcopy",
    symbol: "NIFTY26DEC1525850CE",
    expired: true,
  });
  expect(chooseHistoricalContract(chain, signal(25901))).toBeUndefined();
  expect(chooseHistoricalContract(chain, signal(25875))).toBeUndefined();
  expect(chooseHistoricalContract(chain, signal(25925))?.strike).toBe(25950);
});
it("does not substitute a current lot or accept a missing exchange file", async () => {
  const read = vi.fn(async () => {
    throw Error("missing");
  });
  await expect(
    catalog(
      async () => ({ status: "success", data: [call(25850)] }),
      "NIFTY 50",
      day,
      true,
      undefined,
      read,
    ),
  ).rejects.toThrow("metadata unavailable");
  const verified = await catalog(
    async () => ({
      status: "success",
      data: [{ ...call(25850), lot_size: 75 }],
    }),
    "NIFTY 50",
    day,
    true,
    undefined,
    read,
  );
  expect(verified[0]?.lotSize).toBe(75);
  expect(read).toHaveBeenCalledTimes(1);
});
