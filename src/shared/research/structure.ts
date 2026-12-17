import {
  aligned,
  beyond,
  breakLevel,
  buffer,
  liquidity,
  opposite,
  sides,
  touch,
  type Module,
  type Side,
} from "./model";
function structure(fake: boolean): Module {
  return {
    name: fake ? "Opening Range Fake Breakout" : "Liquidity Sweep + CHoCH",
    version: "1.0.0",
    create() {
      let pending:
        | { at: number; d: Side; level: number; stop: number; broken?: number }
        | undefined;
      return (c) => {
        const { p, b, step, now, opening, prior, highs, lows, zones } = c;
        if (fake && !opening) return "Opening range incomplete";
        if (pending) {
          const { at, d, level, stop, broken } = pending;
          const limit = (fake ? p.fakeWait : p.chochWait) * step;
          if (now - at > limit || beyond(stop, opposite(b, d), d))
            pending = undefined;
          else if (beyond(b.close, level, d)) {
            if (!broken) {
              zones.push({
                name: fake ? "BOS" : "CHoCH",
                high: level,
                low: level,
                from: at - step,
                to: b.time,
                side: d,
              });
              if (!fake && p.chochRetest) {
                pending.broken = now;
                return;
              }
            } else if (
              !touch(b, level, p.retestTolerance * b.atr) ||
              !aligned(b, d)
            )
              return;
            pending = undefined;
            const t1 = fake ? (opening!.high + opening!.low) / 2 : undefined;
            if (t1 !== undefined && !beyond(t1, b.close, d)) return;
            return {
              detected: at,
              side: d,
              stop: buffer(c, d, stop),
              t1,
              target: fake
                ? d === 1
                  ? opening!.high
                  : opening!.low
                : p.liquidityTarget
                  ? liquidity(c, d)
                  : undefined,
            };
          }
        }
        if (pending) return;
        if (!fake && (highs.length < 2 || lows.length < 2))
          return "Confirmed swing structure required";
        for (const d of sides) {
          const level = breakLevel(c, d);
          if (level === undefined || beyond(b.close, level, d)) continue;
          if (
            !fake &&
            (!beyond(highs.at(-2)!, highs.at(-1)!, d) ||
              !beyond(lows.at(-2)!, lows.at(-1)!, d))
          )
            continue;
          const swings = d === 1 ? lows : highs;
          const refs = (fake ? [opening] : [opening, prior]).flatMap((v) =>
            v ? [d === 1 ? v.low : v.high] : [],
          );
          if (!fake) refs.push(...swings);
          const stop = opposite(b, d);
          const swept = refs.find(
            (v) =>
              beyond(b.close, v, d) &&
              beyond(v, stop, d) &&
              Math.abs(v - stop) >= p.penetration * b.atr,
          );
          if (
            swept === undefined ||
            (fake && (b.close >= opening!.high || b.close <= opening!.low))
          )
            continue;
          const equal =
            swings.filter(
              (v) => Math.abs(v - swept) <= p.equalTolerance * b.atr,
            ).length >= 2;
          zones.push({
            name: fake
              ? "Fake breakout"
              : equal
                ? "Equal level sweep"
                : "Liquidity sweep",
            high: swept,
            low: swept,
            from: b.time,
            to: b.time,
            side: d,
          });
          pending = { at: now, d, level, stop };
          break;
        }
      };
    },
  };
}
export const sweep = structure(false),
  fake = structure(true);
