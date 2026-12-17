import {
  aligned,
  beyond,
  buffer,
  extreme,
  noVolume,
  opposite,
  sides,
  touch,
  type Module,
} from "./model";
export const pullback: Module = {
  name: "VWAP Trend Pullback",
  version: "1.1.0",
  create: () => (c) => {
    const { b, prev, today, p } = c;
    if (!Number.isFinite(b.vwap)) return noVolume;
    const before = today.at(-2);
    if (!prev || !before || !Number.isFinite(before.trend))
      return "Trend warm-up";
    for (const d of sides)
      if (
        beyond(before.close, before.vwap, d) &&
        beyond(prev.trend, before.trend, d) &&
        beyond(b.trend, prev.trend, d) &&
        touch(prev, prev.vwap, p.pullbackTolerance * prev.atr) &&
        aligned(prev, d) &&
        beyond(prev.close, prev.vwap, d) &&
        aligned(b, d) &&
        !beyond(opposite(prev, d), opposite(b, d), d) &&
        beyond(b.close, b.vwap, d) &&
        beyond(b.close, extreme(prev, d), d)
      )
        return {
          side: d,
          stop: buffer(c, d, opposite(prev, d)),
          detected: b.time,
        };
  },
};
export const reversion: Module = {
  name: "VWAP Mean Reversion",
  version: "1.1.0",
  create: () => (c) => {
    const { b, prev, today, p } = c;
    if (!Number.isFinite(b.vwap)) return noVolume;
    if (
      !prev ||
      !today.length ||
      !Number.isFinite(prev.adx) ||
      !Number.isFinite(b.adx)
    )
      return "ADX warm-up";
    if (prev.adx >= p.adxLimit || b.adx >= p.adxLimit || !(prev.sd > 0)) return;
    for (const d of sides) {
      const band = prev.vwap - d * p.deviations * prev.sd;
      if (
        d * (opposite(prev, d) - band) <= 0 &&
        beyond(b.close, b.vwap - d * p.deviations * b.sd, d) &&
        beyond(b.vwap, b.close, d) &&
        aligned(b, d) &&
        beyond(b.close, extreme(prev, d), d)
      ) {
        const stop =
          d === 1 ? Math.min(prev.low, b.low) : Math.max(prev.high, b.high);
        return {
          side: d,
          detected: b.time,
          stop: buffer(c, d, stop),
          target: b.vwap,
        };
      }
    }
  },
};
