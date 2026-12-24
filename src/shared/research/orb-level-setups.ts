import type { Candle } from "../chart-strategies";

export const levelSetupNames = [
  "1st ORB L Breakdown",
  "ORB L Reclaim",
  "Mid-Range Rejection",
  "2nd ORB L Breakdown",
  "PDL Support Bounce",
] as const;

export type LevelSetup = (typeof levelSetupNames)[number];
type Levels = {
  low: number;
  mid: number;
  width: number;
  band: number;
  pdl?: number;
};
type Candidate = {
  kind: LevelSetup;
  side: 1 | -1;
  stop: number;
  target?: number;
};

// Track price crossings independently of which trades pass the entry filters.
export class OrbLevelTracker {
  private firstBreak = false;
  private secondBreak = false;
  private breakdownLow?: number;
  private base: Candle[] = [];

  next(prev: Candle, bar: Candle, levels: Levels): Candidate | undefined {
    const { low, mid, width, band, pdl } = levels;
    const buffer = Math.max(0.01, width * 0.01);
    const base = this.base;
    if (bar.close >= low && bar.close <= low + width * 0.2) {
      this.base = [...base.slice(-2), bar];
    } else {
      this.base = [];
    }

    if (
      prev.close >= low &&
      bar.close < low &&
      this.breakdownLow === undefined
    ) {
      this.breakdownLow = bar.low;
      const first = !this.firstBreak;
      this.firstBreak = true;
      if (first) {
        return {
          kind: "1st ORB L Breakdown",
          side: -1,
          stop: low + buffer,
          target: pdl,
        };
      }
      if (!this.secondBreak && base.length === 3) {
        const top = Math.max(...base.map((c) => c.high));
        const bottom = Math.min(...base.map((c) => c.low));
        if (top - bottom <= width * 0.3 && bar.close < bottom) {
          this.secondBreak = pdl !== undefined && pdl < bar.close;
          return {
            kind: "2nd ORB L Breakdown",
            side: -1,
            stop: top + buffer,
            target: pdl,
          };
        }
      }
      return;
    }

    if (this.breakdownLow !== undefined) {
      const extreme = Math.min(this.breakdownLow, bar.low);
      if (bar.close > low) {
        this.breakdownLow = undefined;
        if (bar.close < mid) {
          return {
            kind: "ORB L Reclaim",
            side: 1,
            stop: extreme - buffer,
            target: mid,
          };
        }
      } else {
        this.breakdownLow = extreme;
      }
    }

    const swing = Math.max(prev.high, bar.high);
    if (
      prev.close > low &&
      prev.close <= mid + band &&
      (prev.close >= mid - band || bar.high >= mid - band) &&
      swing <= mid + band &&
      bar.close < prev.close &&
      bar.close < mid &&
      bar.close > low
    ) {
      return {
        kind: "Mid-Range Rejection",
        side: -1,
        stop: swing + buffer,
        target: low,
      };
    }

    const lowerWick = Math.min(bar.open, bar.close) - bar.low;
    if (
      pdl !== undefined &&
      bar.low <= pdl &&
      bar.close > pdl &&
      bar.close < low &&
      lowerWick >= 0.3 * (bar.high - bar.low)
    ) {
      return {
        kind: "PDL Support Bounce",
        side: 1,
        stop: bar.low - buffer,
        target: low,
      };
    }
  }
}
