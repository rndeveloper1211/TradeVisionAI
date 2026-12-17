import { type PremiumCandle } from "../../src/shared/risk/premium-data";

export const at = Date.parse("2025-01-02T09:30:00+05:30") / 1000;
export const contractId = "test-2025-01-02-CE-12345";
export const candle = (
  i: number,
  o: number,
  h: number,
  l: number,
  c: number,
  id = contractId,
): PremiumCandle => ({
  kind: "OPTION_PREMIUM",
  contractId: id,
  openSec: at + i * 60,
  durationSec: 60,
  openPaise: o,
  highPaise: h,
  lowPaise: l,
  closePaise: c,
});
export const history = [
  candle(-4, 10000, 10200, 9900, 10100),
  candle(-3, 10100, 10400, 10000, 10100),
  candle(-2, 10100, 10300, 9700, 9800),
  candle(-1, 9800, 10100, 9800, 10000),
];
