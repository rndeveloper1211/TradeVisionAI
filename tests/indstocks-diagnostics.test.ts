import { expect, it } from "vitest";
import {
  failureReason,
  HistoricalOptionService,
} from "../src/main/indices/historical-options";
import type { PremiumDiagnostics } from "../src/shared/schemas/ipc";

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
