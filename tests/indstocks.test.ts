import { expect, it, vi } from "vitest";
import { indCandles } from "../src/main/browser/indstocks";
import { commandSchema } from "../src/shared/schemas/ipc";
import { liveKeys } from "../src/main/browser/live-chart";
const open = Date.UTC(2026, 11, 15, 3, 45) / 1000;
const q = {
  type: "indCandles",
  minutes: 1,
  code: "NSE_3045",
  token: "dummy",
} as const;
it("uses the fixed API host and excludes forming and invalid candles", async () => {
  const row = { ts: open, o: 100, h: 110, l: 95, c: 101 };
  const request = vi.fn(async () =>
    Response.json({
      success: true,
      data: {
        NSE_3045: {
          candles: [
            row,
            { ...row, ts: open + 120 },
            { ...row, ts: open + 60, h: 96 },
          ],
        },
      },
    }),
  );
  const res = await indCandles(q, open + 125, request);
  expect(request).toHaveBeenCalledWith(
    new URL(
      "https://api.indstocks.com/market/historical/1minute?scrip-codes=NSE_3045&start_time=" +
        open * 1000 +
        "&end_time=" +
        (open + 125) * 1000,
    ),
    expect.objectContaining({
      redirect: "error",
      headers: { Authorization: q.token },
    }),
  );
  expect(res.bars).toEqual([
    { time: open + 60, open: 100, high: 110, low: 95, close: 101 },
  ]);
  expect(res.feed).toBe("Waiting for data");
  expect((await indCandles(q, open + 65, request)).feed).toBe("LIVE");
});
it("skips weekends and forming bars and stops on auth failure", async () => {
  const request = vi.fn(async () => new Response(null, { status: 401 }));
  for (const t of [open + 61, open + 86400 * 4 + 600, open + 23000])
    expect((await indCandles(q, t, request)).bars).toEqual([]);
  expect(request).not.toHaveBeenCalled();
  expect((await indCandles(q, open + 65, request)).stop).toBe(true);
  expect(commandSchema.safeParse({ ...q, code: "NSE_1&extra=1" }).success).toBe(
    false,
  );
});
it("shows only closed valid TradeOne OHLC", () => {
  const view = {
    symbol: "NIFTY",
    resolution: "1",
    from: open,
    to: open + 80,
    last: open,
    prices: [100, 110, 95, 105],
  };
  expect(liveKeys(view, open + 80).candle?.close).toBe(105);
  expect(liveKeys(view, open + 55).candle).toBeUndefined();
  expect(
    liveKeys({ ...view, prices: [100, 99, 95, 105] }, open + 80).candle,
  ).toBeUndefined();
});
