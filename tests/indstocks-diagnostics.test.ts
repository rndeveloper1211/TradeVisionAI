import { expect, it } from "vitest";
import {
  catalog,
  failureReason,
  HistoricalOptionService,
} from "../src/main/indices/historical-options";
import type { PremiumDiagnostics } from "../src/shared/schemas/ipc";

const leg = {
  trading_symbol: "NIFTY26DEC1525750PE",
  strike_price: 25750,
  expiry: "2026-12-15",
  lot_size: 65,
  option_type: "PE",
};
it("isolates malformed successful chain rows and validates the independent expired search", async () => {
  const paths: string[] = [];
  const reasons: string[] = [];
  const rows = await catalog(
    async (path, q) => {
      paths.push(path);
      if (path.endsWith("/contracts"))
        return { status: "success", data: [{ ...leg, lot_size: "private" }] };
      expect(q).toMatchObject({
        expiry_from: leg.expiry,
        expiry_to: leg.expiry,
        instrument_type: "OPTIDX",
        underlying: "NIFTY",
        segment: "DERIVATIVE",
        page: "1",
        page_size: "100",
      });
      return {
        status: "success",
        data: { instruments: [leg], page: 1, page_size: 100, count: 1 },
      };
    },
    "NIFTY 50",
    leg.expiry,
    true,
    (reason) => reasons.push(reason),
  );
  expect(paths).toEqual([
    "instruments/expired/contracts",
    "instruments/expired/search",
  ]);
  expect(reasons[0]).toContain("lot_size invalid_type");
  expect(reasons[0]).not.toContain("private");
  expect(rows).toEqual([
    {
      symbol: leg.trading_symbol,
      side: "PE",
      expiry: leg.expiry,
      strike: 25750,
      lotSize: 65,
      expired: true,
    },
  ]);
});
it("never changes endpoints after broker rejection or uses partial expired search results", async () => {
  let calls = 0;
  await expect(
    catalog(
      async () => {
        calls++;
        throw Error("HTTP 403");
      },
      "NIFTY 50",
      leg.expiry,
      true,
    ),
  ).rejects.toThrow("HTTP 403");
  expect(calls).toBe(1);
  await expect(
    catalog(
      async (path) =>
        path.endsWith("/contracts")
          ? { status: "success", data: [] }
          : {
              status: "success",
              data: {
                instruments: [leg, leg],
                page: 1,
                page_size: 100,
                count: 2,
              },
            },
      "NIFTY 50",
      leg.expiry,
      true,
    ),
  ).rejects.toThrow("Duplicate symbol");
});
it("does not infer account permissions or repeat reflected values from HTTP status", () => {
  for (const status of [401, 403]) {
    expect(failureReason(status, { message: "private text" })).toMatch(
      /unknown/,
    );
    expect(failureReason(status, { message: "private text" })).not.toContain(
      "private",
    );
    expect(failureReason(status, { error_type: "UserException" })).toContain(
      "restricted",
    );
    expect(failureReason(status, { error_type: "TokenException" })).toContain(
      "revoked",
    );
    expect(failureReason(status, { message: "access token expired" })).toMatch(
      /^Expired/,
    );
    expect(failureReason(status, { message: "Invalid token" })).toMatch(
      /^Invalid/,
    );
  }
  expect(failureReason(400, { debug_info: "Invalid scrip codes" })).toContain(
    "scrip",
  );
  expect(failureReason(404, {})).toContain("resource");
});

it("isolates a failed expired expiry lookup from current option checks and profile", async () => {
  const health: PremiumDiagnostics = {
    connected: true,
    verified: false,
    testing: true,
    progress: "",
    checks: {},
  };
  const paths: string[] = [];
  const service = new HistoricalOptionService(async (input, init) => {
    const url = new URL(String(input));
    paths.push(url.pathname);
    if (
      new Headers(init?.headers).get("Authorization") !== "fixture" ||
      init?.redirect !== "error" ||
      (init?.method ?? "GET") !== "GET"
    )
      throw Error();
    if (url.pathname === "/user/profile")
      return Response.json({ status: "success", data: { user_id: "private" } });
    if (url.pathname.endsWith("/expired/expiries"))
      return Response.json(
        { success: false, message: "private" },
        { status: 403 },
      );
    if (url.pathname.endsWith("/expiries"))
      return Response.json({ status: "success", data: ["2026-12-22"] });
    if (url.pathname.endsWith("/search"))
      return Response.json({
        status: "success",
        data: {
          count: 1,
          page: 1,
          page_size: 100,
          instruments: [
            {
              trading_symbol: "NIFTY26DEC2225000CE",
              strike_price: 25000,
              expiry: "2026-12-22",
              lot_size: 65,
              option_type: "CE",
              security_id: "123",
            },
          ],
        },
      });
    const key = url.searchParams.get("scrip-codes")!;
    const start = Date.parse("2026-12-18T09:15:00+05:30");
    if (+url.searchParams.get("start_time")! !== start) throw Error();
    return Response.json({
      success: true,
      data: {
        [key]: {
          candles: [{ ts: start / 1000, o: 100, h: 101, l: 99, c: 100, v: 5 }],
        },
      },
    });
  });
  await service.diagnose(
    "fixture",
    () => true,
    health,
    Date.parse("2026-12-19T12:00:00+05:30") / 1000,
    async () => "13",
  );
  expect(health.verified).toBe(true);
  expect(health.checks.index).toContain("NIDX_13");
  expect(health.checks.currentCandles).toContain("NFO_123");
  expect(health.checks.expiredExpiry).toContain(
    "/market/instruments/expired/expiries HTTP 403",
  );
  expect(health.checks.expiredContracts).toBeUndefined();
  expect(JSON.stringify(health)).not.toContain("private");
  expect(paths).toHaveLength(6);
});
