import { add, nonblank, positive } from "./money";

/** All candles are option premiums for exactly one identified long CE/PE contract. */
export type PremiumCandle = Readonly<{
  kind: "OPTION_PREMIUM";
  contractId: string;
  openSec: number;
  durationSec: number;
  openPaise: number;
  highPaise: number;
  lowPaise: number;
  closePaise: number;
}>;
export function candleCloseSec(bar: PremiumCandle): number {
  return add(
    positive(bar.openSec, "openSec"),
    positive(bar.durationSec, "durationSec"),
  );
}
export function validatePremiumCandle(
  bar: PremiumCandle,
  contractId: string,
): void {
  nonblank(contractId, "contractId");
  if (bar.kind !== "OPTION_PREMIUM" || bar.contractId !== contractId) {
    throw new RangeError("wrong premium contract");
  }
  candleCloseSec(bar);
  for (const p of [
    bar.openPaise,
    bar.highPaise,
    bar.lowPaise,
    bar.closePaise,
  ]) {
    positive(p, "premium OHLC");
  }
  if (
    bar.highPaise < Math.max(bar.openPaise, bar.closePaise) ||
    bar.lowPaise > Math.min(bar.openPaise, bar.closePaise)
  ) {
    throw new RangeError("inconsistent OHLC");
  }
}

/** Ignore future/developing bars; return only the contiguous completed suffix.
 * A missing interval or interval change resets indicator warm-up. */
export function completedPremiumHistory(
  bars: readonly PremiumCandle[],
  contractId: string,
  asOfSec: number,
): readonly PremiumCandle[] {
  positive(asOfSec, "asOfSec");
  nonblank(contractId, "contractId");
  let suffix: PremiumCandle[] = [];
  let previous: PremiumCandle | undefined;
  for (const bar of bars) {
    if (positive(bar.openSec, "openSec") >= asOfSec) continue;
    if (candleCloseSec(bar) > asOfSec) continue;
    validatePremiumCandle(bar, contractId);
    if (previous) {
      if (bar.openSec < candleCloseSec(previous))
        throw new RangeError("overlapping or unsorted candles");
      if (
        bar.openSec !== candleCloseSec(previous) ||
        bar.durationSec !== previous.durationSec
      )
        suffix = [];
    }
    suffix.push(bar);
    previous = bar;
  }
  // Missing the last expected close is stale history, not a prior indicator.
  if (previous && candleCloseSec(previous) !== asOfSec) return [];
  return suffix;
}

/** Parse explicitly supplied one-contract CSV, decimal rupee premiums -> exact paise. */
export function parsePremiumCsv(
  csv: string,
  contractId: string,
  durationSec: number,
): PremiumCandle[] {
  nonblank(contractId, "contractId");
  positive(durationSec, "durationSec");
  const lines = csv
    .trim()
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/);
  if (lines.shift() !== "time,open,high,low,close")
    throw new RangeError("premium CSV header");
  const parsePrice = (s: string): number => {
    if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new RangeError("premium precision");
    const [whole = "", fraction = ""] = s.split(".");
    const v = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
    if (v > BigInt(Number.MAX_SAFE_INTEGER))
      throw new RangeError("premium overflow");
    return positive(Number(v), "premium");
  };
  const bars = lines.map((line): PremiumCandle => {
    const [time, open, high, low, close, ...extra] = line.split(",");
    if (
      !time ||
      !/^\d+$/.test(time) ||
      open === undefined ||
      high === undefined ||
      low === undefined ||
      close === undefined ||
      extra.length
    ) {
      throw new RangeError("premium CSV row");
    }
    const bar: PremiumCandle = {
      kind: "OPTION_PREMIUM",
      contractId,
      openSec: Number(time),
      durationSec,
      openPaise: parsePrice(open),
      highPaise: parsePrice(high),
      lowPaise: parsePrice(low),
      closePaise: parsePrice(close),
    };
    validatePremiumCandle(bar, contractId);
    return bar;
  });
  for (let i = 1; i < bars.length; i++) {
    const previous = bars[i - 1]!;
    if (bars[i]!.openSec < candleCloseSec(previous))
      throw new RangeError("unsorted or duplicate CSV candles");
  }
  return bars;
}
