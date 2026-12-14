import { describe, expect, it } from "vitest";
import { parseChartOhlc } from "../src/shared/utils/chart-ohlc";

describe("chart OHLC", () => {
  it("reads explicitly labeled prices, including TradingView's compact legend", () => {
    expect(
      parseChartOhlc("NIFTY 50 · 5m · O24,001.20H24,120.50L23,990C24,110"),
    ).toEqual({
      open: 24001.2,
      high: 24120.5,
      low: 23990,
      close: 24110,
    });
    expect(
      parseChartOhlc(
        "Open: 1,00,010 High: 1,00,020 Low: 1,00,000 Close: 1,00,015",
      )?.close,
    ).toBe(100015);
  });

  it.each([
    "101 106 99 104",
    "O 101 H 106 L 99",
    "O 101 H 99 L 105 C 104",
    "O 10,,1 H 106 L 99 C 104",
  ])(
    "rejects an incomplete, ambiguous, or invalid chart reading: %s",
    (legend) => expect(parseChartOhlc(legend)).toBeUndefined(),
  );
});
