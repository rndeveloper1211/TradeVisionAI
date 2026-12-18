import { dayOpen, validateBars, type Candle } from "../chart-strategies";
import type { Side, Zone } from "./model";

// Intraday reference levels, not entries: three closed bars either side of a
// swing; a supply/demand base requires a subsequent displacement through a
// previously confirmed opposing swing. Only the current contiguous session is used.
export function marketStructure(
  input: Candle[],
  asOf: number,
  step: number,
): Zone[] {
  if (
    !Number.isSafeInteger(asOf) ||
    !Number.isSafeInteger(step) ||
    step <= 0 ||
    step > 22500
  )
    return [];
  const start = dayOpen(asOf);
  const rows = validateBars(
    input.filter((b) => b.time >= start && b.time + step <= asOf),
    asOf,
    step,
  );
  if (!rows.length || rows.some((b, i) => b.time !== start + i * step))
    return [];

  return verifiedStructure(rows);
}

// Only callers that have already reconciled complete, ordered candle sessions
// may use this cross-session form (for higher regular minute timeframes).
export function verifiedStructure(rows: Candle[]): Zone[] {
  if (!rows.length) return [];
  const levels: Zone[] = [],
    zones: Zone[] = [];
  const swing = 3;
  const priorAtr = 14;
  for (let i = 0; i < rows.length; i++) {
    const bar = rows[i]!;
    const prev = rows[i - 1];
    const broken = (z: Zone) =>
      z.side === 1 ? bar.close < z.low : bar.close > z.high;
    for (const z of [...levels, ...zones]) {
      if (z.state === "invalidated") continue;
      z.to = bar.time;
      if (broken(z)) z.state = "invalidated";
      else if (
        z.high > z.low &&
        bar.time > z.from &&
        bar.low <= z.high &&
        bar.high >= z.low
      )
        z.state = "mitigated";
    }

    // The level must have been confirmed BEFORE the displacement candle.
    if (i >= priorAtr && prev) {
      const tr = rows.slice(i - priorAtr, i).map((b, j) => {
        const previous = rows[i - priorAtr + j - 1]?.close ?? b.open;
        return Math.max(
          b.high - b.low,
          Math.abs(b.high - previous),
          Math.abs(b.low - previous),
        );
      });
      const atr = tr.reduce((sum, value) => sum + value, 0) / priorAtr;
      const width = bar.high - bar.low;
      const side: Side = bar.close > bar.open ? 1 : -1;
      if (
        atr > 0 &&
        width >= 1.5 * atr &&
        Math.abs(bar.close - bar.open) >= 0.7 * width
      ) {
        const ref = levels
          .filter(
            (z) =>
              z.side === -side &&
              z.from < bar.time &&
              z.state === "invalidated" &&
              z.to === bar.time &&
              (side === 1
                ? prev.close <= z.high && bar.close > z.high
                : prev.close >= z.low && bar.close < z.low),
          )
          .sort((a, b) => b.from - a.from)[0];
        const base = rows
          .slice(Math.max(0, i - 5), i)
          .reverse()
          .find((b) => side * (b.close - b.open) < 0);
        // Previously invalidated pivots must not spawn another zone on a later revisit.
        if (
          ref &&
          base &&
          base.high > base.low &&
          (side === 1 ? bar.close > base.high : bar.close < base.low)
        ) {
          const duplicate = zones.some(
            (z) =>
              z.side === side &&
              z.state !== "invalidated" &&
              z.low <= base.high &&
              z.high >= base.low,
          );
          if (!duplicate)
            zones.push({
              name: side === 1 ? "Demand zone" : "Supply zone",
              side,
              from: base.time,
              to: bar.time,
              low: base.low,
              high: base.high,
              state: "fresh",
            });
        }
      }
    }
    if (i >= 2 * swing) {
      const window = rows.slice(i - 2 * swing, i + 1),
        pivot = window[swing]!;
      const others = window.filter((_, j) => j !== swing);
      const register = (side: Side, price: number) => {
        if (
          levels.some(
            (z) =>
              z.side === side && z.low === price && z.state !== "invalidated",
          )
        )
          return;
        levels.push({
          name: side === 1 ? "Support" : "Resistance",
          side,
          from: bar.time,
          to: bar.time,
          low: price,
          high: price,
          state: "fresh",
        });
      };
      if (others.every((b) => b.high < pivot.high)) register(-1, pivot.high);
      if (others.every((b) => b.low > pivot.low)) register(1, pivot.low);
    }
  }
  const last = rows.at(-1)!;
  const nearest = (items: Zone[], side: Side) =>
    items
      .filter(
        (z) =>
          z.side === side &&
          z.state !== "invalidated" &&
          (side === 1 ? z.low <= last.close : z.high >= last.close),
      )
      .sort(
        (a, b) =>
          Math.abs(last.close - (side === 1 ? a.high : a.low)) -
            Math.abs(last.close - (side === 1 ? b.high : b.low)) ||
          b.from - a.from,
      )
      .slice(0, 2);
  return [
    ...nearest(levels, 1),
    ...nearest(levels, -1),
    ...nearest(zones, 1),
    ...nearest(zones, -1),
  ];
}
