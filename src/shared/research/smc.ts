import {
  aligned,
  beyond,
  breakLevel,
  buffer,
  liquidity,
  sides,
  type Module,
  type Side,
  type Zone,
  type Setup,
} from "./model";
import { body, range } from "./indicators";
export const smc: Module = {
  name: "SMC FVG + Order Block",
  version: "1.1.0",
  create() {
    type Active = {
      zone: Zone;
      at: number;
      d: Side;
      retest?: number;
      used?: boolean;
    };
    const active: Active[] = [];
    let displacement: { at: number; d: Side; edge: number } | undefined;
    return (c) => {
      const { b, prev, p, now, step, today, zones, lower, higher } = c;
      let signal: Setup | undefined;
      const register = (
        name: string,
        d: Side,
        from: number,
        low: number,
        high: number,
      ) => {
        const zone: Zone = {
          name,
          side: d,
          from,
          to: b.time,
          high,
          low,
          state: "fresh",
        };
        zones.push(zone);
        active.push({ zone, at: now, d });
      };
      for (const item of active) {
        const { zone, d, at } = item;
        if (zone.state === "invalidated" || zone.state === "expired") continue;
        zone.to = b.time;
        const edge = d === 1 ? zone.low : zone.high;
        if (beyond(edge, b.close, d)) {
          zone.state = "invalidated";
          continue;
        }
        if (now - at > p.zoneExpiry * step) {
          zone.state = "expired";
          continue;
        }
        if (item.used) continue;
        if (
          item.retest === undefined &&
          b.low <= zone.high &&
          b.high >= zone.low
        ) {
          zone.state = "mitigated";
          item.retest = now;
          continue;
        }
        if (!item.retest || !higher || !aligned(higher, d) || !lower.length)
          continue;
        const last = lower.at(-1)!;
        if (
          last.time < item.retest ||
          last.time + p.confirmation * 60 > now ||
          higher.time + p.higher * 60 > now ||
          !aligned(last, d) ||
          !beyond(last.close, d === 1 ? zone.high : zone.low, d)
        )
          continue;
        item.used = true;
        signal ??= {
          side: d,
          detected: at,
          stop: buffer(c, d, edge),
          target: p.liquidityTarget ? liquidity(c, d) : undefined,
          note: zone.name,
        };
      }
      if (displacement && prev && displacement.at === b.time) {
        const { d, edge } = displacement;
        const lo = d === 1 ? edge : b.high,
          hi = d === 1 ? b.low : edge;
        if (hi > lo && hi - lo >= p.gapSize * prev.atr)
          register("FVG", d, b.time - 2 * step, lo, hi);
      }
      displacement = undefined;
      if (
        prev &&
        today.length &&
        range(b) >= p.displacement * b.atr &&
        body(b) >= p.displacementBody
      ) {
        for (const d of sides) {
          const level = breakLevel(c, d);
          if (
            level === undefined ||
            !aligned(b, d) ||
            !beyond(b.close, level, d) ||
            beyond(prev.close, level, d)
          )
            continue;
          zones.push({
            name: "BOS",
            from: prev.time,
            to: b.time,
            low: level,
            high: level,
            side: d,
          });
          const block = today
            .slice(-p.blockLookback)
            .reverse()
            .find((x) => aligned(x, d === 1 ? -1 : 1));
          if (block)
            register("Order block", d, block.time, block.low, block.high);
          displacement = { at: now, d, edge: d === 1 ? prev.high : prev.low };
        }
      }
      if (!lower.length || !higher)
        return "Closed higher and lower timeframe data required";
      return signal;
    };
  },
};
