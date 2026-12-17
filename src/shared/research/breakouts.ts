import {
  aligned,
  beyond,
  buffer,
  opposite,
  sides,
  touch,
  type Module,
  type Side,
} from "./model";
function breakout(previous: boolean): Module {
  return {
    name: previous ? "PDH/PDL Breakout + Retest" : "15 Minute ORB + Retest",
    version: "1.1.0",
    create() {
      let wait:
        | { d: Side; level: number; at: number; retest?: number; gap: boolean }
        | undefined;
      return (c) => {
        const { p, b, prev, opening, prior, now, today, step } = c;
        const levels = previous ? prior : opening;
        if (!levels)
          return previous
            ? "Complete previous session required"
            : "Opening range incomplete";
        if (wait) {
          const { d, level, at, retest, gap } = wait;
          if (
            now - at > p.retestWait * step ||
            (beyond(level, b.close, d) &&
              Math.abs(b.close - level) > p.retestTolerance * b.atr)
          )
            wait = undefined;
          else if (
            retest !== undefined &&
            aligned(b, d) &&
            beyond(b.close, level, d)
          ) {
            wait = undefined;
            return {
              side: d,
              detected: at,
              stop: buffer(
                c,
                d,
                d === 1 ? Math.min(retest, b.low) : Math.max(retest, b.high),
              ),
              note: gap ? "Gap retest" : "Retest",
            };
          } else if (touch(b, level, b.atr * p.retestTolerance)) {
            const v = opposite(b, d);
            wait.retest =
              retest === undefined
                ? v
                : d === 1
                  ? Math.min(v, retest)
                  : Math.max(v, retest);
          }
        }
        if (wait) return;
        for (const d of sides) {
          const level = d === 1 ? levels.high : levels.low;
          if (
            !beyond(b.close, level, d) ||
            (today.length && prev && beyond(prev.close, level, d))
          )
            continue;
          if (!previous && p.directOrb)
            return {
              side: d,
              detected: now,
              stop: buffer(c, d, opposite(b, d)),
              note: "Direct breakout",
            };
          wait = {
            d,
            level,
            at: now,
            gap: !!previous && beyond(today[0]?.open ?? b.open, level, d),
          };
        }
      };
    },
  };
}
export const orb = breakout(false),
  daily = breakout(true);
export const compression: Module = {
  name: "Volatility Compression Breakout",
  version: "1.1.0",
  create() {
    let box:
      | { high: number; low: number; from: number; to: number; count: number }
      | undefined;
    return (c) => {
      const { b, step, now, p } = c;
      if (!Number.isFinite(b.threshold)) return "Bandwidth history incomplete";
      if (box && now - box.to > p.compressionWait * step) box = undefined;
      if (box && box.count >= p.compressionBars) {
        for (const d of sides) {
          if (!beyond(b.close, d === 1 ? box.high : box.low, d)) continue;
          const old = box;
          box = undefined;
          if (b.high - b.low < p.expansion * b.atr) return;
          return {
            side: d,
            detected: old.from + step * p.compressionBars,
            breakout: {
              kind: "CONTINUATION",
              breakoutCloseSec: now,
              requireRetest: false,
              level: { price: d === 1 ? old.high : old.low, knownSec: old.to },
            },
            stop: p.compressionStopATR
              ? b.close - d * b.atr * p.compressionStopATR
              : d === 1
                ? old.low
                : old.high,
          };
        }
      }
      if (b.width < b.threshold) {
        if (!box || box.to !== b.time)
          box = { high: b.high, low: b.low, from: b.time, to: now, count: 1 };
        else {
          box.high = Math.max(box.high, b.high);
          box.low = Math.min(box.low, b.low);
          box.count++;
          box.to = now;
        }
        if (box.count >= p.compressionBars) {
          const last = c.zones.find(
            (z) => z.name === "Compression" && z.from === box!.from,
          );
          if (last)
            Object.assign(last, { high: box.high, low: box.low, to: b.time });
          else
            c.zones.push({
              name: "Compression",
              from: box.from,
              to: b.time,
              high: box.high,
              low: box.low,
            });
        }
      } else if (box && box.count < p.compressionBars) box = undefined;
    };
  },
};
