import { body, high, low, range, type Point } from "./indicators";
import {
  aligned,
  beyond,
  extreme,
  opposite,
  sides,
  swing,
  type Module,
  type Side,
} from "./model";
export const momentum: Module = {
  name: "Intraday Momentum Breakout",
  version: "1.1.0",
  create: () => (c) => {
    const { b, p, history, now } = c;
    if (!Number.isFinite(b.ms) || history.length < p.rangeLookback)
      return "EMA or range warming up";
    if (
      range(b) <= 0 ||
      body(b) < p.momentumBody ||
      range(b) < p.momentumMin * b.atr ||
      range(b) > p.momentumMax * b.atr
    )
      return;
    const prior = history.slice(-p.rangeLookback);
    for (const d of sides)
      if (
        beyond(b.mf, b.ms, d) &&
        beyond(b.close, d === 1 ? high(prior) : low(prior), d)
      ) {
        const stop = p.momentumSwing ? swing(c, d) : opposite(b, d);
        if (stop === undefined) return "No confirmed swing";
        return { side: d, detected: now, stop };
      }
  },
};
export const big: Module = {
  name: "Big Bar + EMA 9/15",
  version: "1.1.0",
  create() {
    let pending: { bar: Point; d: Side; stop: number }[] = [];
    return (c) => {
      const { p, b, prev, step } = c;
      if (!prev || !Number.isFinite(prev.slow)) return "EMA warming up";
      pending = pending.filter(
        ({ bar, d }) =>
          b.time - bar.time <= p.bigWait * step &&
          !beyond(opposite(bar, d), opposite(b, d), d) &&
          beyond(b.fast, b.slow, d),
      );
      for (const { bar, d, stop } of pending) {
        const edge = extreme(bar, d);
        if (!beyond(b.close, edge, d)) continue;
        pending = pending.filter((x) => x.bar !== bar);
        if (Math.abs(b.close - edge) > p.maxExtension * b.atr) continue;
        return { side: d, detected: bar.time + step, stop };
      }
      if (
        range(b) < p.bigMin * b.atr ||
        range(b) > p.bigMax * b.atr ||
        body(b) < p.bigBody
      )
        return;
      for (const d of sides)
        if (
          aligned(b, d) &&
          beyond(b.fast, b.slow, d) &&
          beyond(b.fast, prev.fast, d) &&
          beyond(b.slow, prev.slow, d)
        ) {
          const stop = p.bigSwing ? swing(c, d) : opposite(b, d);
          if (stop === undefined) return "No confirmed swing";
          pending.push({ bar: b, d, stop });
        }
    };
  },
};
