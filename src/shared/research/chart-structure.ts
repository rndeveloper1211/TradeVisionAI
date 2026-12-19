import {
  compareBars,
  dayOpen,
  validateBars,
  type Candle,
} from "../chart-strategies";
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
export function verifiedStructure(rows: Candle[], all = false): Zone[] {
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
              ...(all ? { displacementTime: bar.time } : {}),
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
      .slice(0, all ? 20 : 2);
  return [
    ...nearest(levels, 1),
    ...nearest(levels, -1),
    ...nearest(zones, 1),
    ...nearest(zones, -1),
  ];
}

// Align to the NSE open. Only a real session close can shorten a bucket.
export function frame(rows: Candle[], base: number, minutes: number) {
  if (base === minutes) return rows;
  if (minutes % base) return [];
  const result: Candle[] = [];
  for (let i = 0; i < rows.length; i++) {
    const first = rows[i]!,
      start = dayOpen(first.time);
    if ((first.time - start) % (minutes * 60)) continue;
    const end = Math.min(start + 22500, first.time + minutes * 60);
    const count = Math.ceil((end - first.time) / (base * 60));
    const part = rows.slice(i, i + count);
    if (
      part.length !== count ||
      part.some((b, j) => b.time !== first.time + j * base * 60)
    )
      continue;
    result.push({
      time: first.time,
      open: first.open,
      close: part.at(-1)!.close,
      high: Math.max(...part.map((b) => b.high)),
      low: Math.min(...part.map((b) => b.low)),
    });
  }
  return result;
}

// Only enrich a complete chart prefix when every minute agrees at chart resolution.
export function matchedMinutes(
  chart: Candle[],
  primary: number,
  minutes: Candle[],
) {
  if (!chart.length || !minutes.length) return;
  const start = chart[0]!.time,
    last = chart.at(-1)!.time;
  const end = Math.min(last + primary * 60, dayOpen(last) + 22500);
  const rows = minutes.filter((b) => b.time >= start && b.time < end);
  const expected = chart.reduce(
    (n, b) => n + Math.min(primary, (dayOpen(b.time) + 22500 - b.time) / 60),
    0,
  );
  if (
    rows.length !== expected ||
    rows.some(
      (b, i) => b.time % 60 !== 0 || (i > 0 && b.time <= rows[i - 1]!.time),
    )
  )
    return;
  const check = compareBars(chart, frame(rows, 1, primary));
  if (
    check.matched === chart.length &&
    !check.unmatched &&
    !check.different &&
    !check.referenceOnly
  )
    return rows;
}

// Descriptive strength only. Preserve actual price boundaries and count one
// visit until price has left the band, even across consecutive wick touches.
export function rankedStructure(
  chart: Candle[],
  primary: number,
  matched?: Candle[],
): Zone[] {
  const last = chart.at(-1);
  if (!last) return [];
  const source = matched ?? chart,
    base = matched ? 1 : primary;
  const end = Math.min(last.time + primary * 60, dayOpen(last.time) + 22500);
  const candidates = [];
  // Use the same five-minute minimum on faster charts to avoid counting
  // one retest repeatedly as the user switches between 1m and 5m.
  for (const tf of new Set([
    5,
    15,
    30,
    60,
    375,
    ...(primary >= 5 || 5 % primary !== 0 ? [primary] : []),
  ])) {
    const bars = frame(source, base, tf);
    if (bars.length < 7) continue;
    const tail = bars.slice(-14);
    const atr =
      tail.reduce(
        (sum, b, i) =>
          sum +
          Math.max(
            b.high - b.low,
            Math.abs(b.high - (tail[i - 1]?.close ?? b.open)),
            Math.abs(b.low - (tail[i - 1]?.close ?? b.open)),
          ),
        0,
      ) / tail.length;
    if (!atr) continue;
    for (const z of verifiedStructure(bars, true)) {
      const side = z.side!;
      const signalTime = z.displacementTime ?? z.from;
      const known = Math.min(signalTime + tf * 60, dayOpen(signalTime) + 22500);
      if (known > end) continue;
      const from = chart.find(
        (b) =>
          Math.min(b.time + primary * 60, dayOpen(b.time) + 22500) >=
          (z.displacementTime ? z.from + 1 : known),
      )?.time;
      if (from === undefined) continue;
      let visits = 0,
        rejection = 0,
        inside = false,
        broken = false;
      const edge = side === 1 ? z.low : z.high;
      for (const b of bars) {
        if (b.time < known) continue;
        const hit =
          b.low <= z.high + atr * 0.12 && b.high >= z.low - atr * 0.12;
        if (hit && !inside) visits++;
        if (hit)
          rejection = Math.max(rejection, (side * (b.close - edge)) / atr);
        inside = hit;
      }
      const final = bars.at(-1)!;
      const closed = Math.min(
        final.time + tf * 60,
        dayOpen(final.time) + 22500,
      );
      for (const b of source)
        if (b.time >= closed && side * (b.close - edge) < 0) broken = true;
      if (broken) continue;
      const distance = Math.max(0, last.close - z.high, z.low - last.close);
      const score =
        Math.min(3, visits) +
        Math.min(2, rejection) +
        (tf >= 15 ? 1 : 0) +
        (z.high > z.low && !visits ? 1 : 0);
      candidates.push({
        z: { ...z, from, to: last.time },
        tf,
        visits,
        rejection,
        score,
        distance,
        band: atr * 0.12,
      });
    }
  }
  const groups: (typeof candidates)[] = [];
  for (const c of candidates.sort(
    (a, b) => b.score - a.score || a.distance - b.distance,
  )) {
    const match = groups.find(
      ([g]) =>
        g &&
        g.z.name === c.z.name &&
        Math.max(c.z.low, g.z.low) - Math.min(c.z.high, g.z.high) <=
          Math.min(g.band, c.band),
    );
    if (match) match.push(c);
    else groups.push([c]);
  }
  const ranked = groups.map((group) => {
    const best = group[0]!;
    const frames = [...new Set(group.map((c) => c.tf))].sort((a, b) => a - b);
    const score = best.score + Math.min(2, frames.length - 1);
    const strength = score >= 4 ? "Strong" : score >= 2 ? "Medium" : "Weak";
    const label =
      best.z.name +
      " · " +
      strength +
      " · " +
      frames.map((t) => (t === 375 ? "D" : t + "m")).join("/") +
      " · " +
      best.visits +
      " retests · " +
      best.rejection.toFixed(1) +
      " ATR" +
      (matched ? " · IND" : " · Angel");
    return { z: { ...best.z, label }, score, distance: best.distance };
  });
  const result: Zone[] = [];
  for (const name of ["Support", "Resistance", "Demand zone", "Supply zone"]) {
    const list = ranked
      .filter((r) => r.z.name === name)
      .sort((a, b) => a.distance - b.distance);
    if (!list.length) continue;
    result.push(list.shift()!.z);
    const strongest = list.sort(
      (a, b) => b.score - a.score || a.distance - b.distance,
    )[0];
    if (strongest) result.push(strongest.z);
  }
  return result;
}
