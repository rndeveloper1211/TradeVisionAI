import type { Candle } from "../../shared/chart-strategies";
import type { Signal } from "../../shared/research/engine";
import type { Zone } from "../../shared/research/model";
import type { ToolbarLayer } from "../../shared/research/request";
import type { Mark } from "./five-minute-patterns";

// Display rules only. Never change the candle tape, strategy result or candidate.
export const palette = {
  support: "#16805b",
  resistance: "#bb3446",
  demand: "#16805b",
  supply: "#bb3446",
  fvg: "#8154b3",
  orb: "#245eb5",
  daily: "#78604b",
  sweep: "#ad680d",
  entry: "#245eb5",
  stop: "#bb3446",
  target: "#16805b",
  warning: "#a16207",
} as const;

export function zoneLayer(name: string): ToolbarLayer | undefined {
  switch (name) {
    case "PDH / PDL":
    case "PDC":
    case "PD Mid":
      return "levels";
    case "ORB":
      return "orb";
    case "FVG":
      return "fvg";
    case "Liquidity sweep":
      return "sweep";
    case "Support":
    case "Resistance":
    case "Demand zone":
    case "Supply zone":
      return "structure";
  }
}

export function signalLayer(name: string): ToolbarLayer | undefined {
  switch (name) {
    case "15m ORB":
      return "orb";
    case "Big Bar":
      return "bigbar";
    case "Liquidity Sweep":
      return "sweep";
    case "Morning Scalp":
      return "scalp";
    case "FVG":
      return "fvg";
  }
}

export function zoneColor(name: string): string | undefined {
  switch (name) {
    case "Support":
      return palette.support;
    case "Resistance":
      return palette.resistance;
    case "Demand zone":
      return palette.demand;
    case "Supply zone":
      return palette.supply;
    case "FVG":
      return palette.fvg;
    case "ORB":
      return palette.orb;
    case "PDH / PDL":
    case "PDC":
      return palette.daily;
    case "Liquidity sweep":
      return palette.sweep;
  }
}

export function signalOutcome(s: Signal, bars: readonly Candle[]) {
  return bars.find(
    (b) =>
      b.time >= s.confirmed &&
      (s.side === 1
        ? b.low <= s.stop || b.high >= s.target
        : b.high >= s.stop || b.low <= s.target),
  );
}

export function toolbarSignals(
  signals: Signal[],
  bars: readonly Candle[],
  history: boolean,
  perStrategy: boolean | "all" = false,
) {
  const unique = new Set<string>();
  const selected: Signal[] = [];
  for (const s of [...signals].sort((a, b) => b.confirmed - a.confirmed)) {
    if (!history && signalOutcome(s, bars)) continue;
    const k = [s.confirmed, s.side, s.entry, s.stop, s.target, s.t1].join("/");
    if (
      unique.has(k) ||
      (perStrategy === true && selected.some((v) => v.strategy === s.strategy))
    )
      continue;
    unique.add(k);
    selected.push(s);
    if (perStrategy !== "all" && selected.length === (history ? 5 : 2)) break;
  }
  return selected.reverse();
}

export function toolbarZones(zones: Zone[], last: Candle, history: boolean) {
  // An invalidated FVG/level remains in the complete result for research,
  // but is not a current reference. Never expand or average price bounds.
  if (history) return zones;
  const active = zones.filter(
    (z) => z.state !== "invalidated" && z.state !== "expired",
  );
  const distance = (z: Zone) =>
    Math.max(0, z.low - last.close, last.close - z.high);
  const selected: Zone[] = [];
  for (const side of [1, -1]) {
    const nearest = active
      .filter((z) => z.name === "FVG" && z.side === side)
      .sort((a, b) => distance(a) - distance(b) || b.from - a.from);
    const keep: Zone[] = [];
    for (const z of nearest) {
      if (keep.some((prior) => prior.low < z.high && z.low < prior.high))
        continue;
      keep.push(z);
      if (keep.length === 2) break;
    }
    selected.push(...keep);
    const sweep = active
      .filter((z) => z.name === "Liquidity sweep" && z.side === side)
      .sort((a, b) => b.from - a.from)[0];
    if (sweep) selected.push(sweep);
  }
  return [
    ...active.filter((z) => z.name !== "FVG" && z.name !== "Liquidity sweep"),
    ...selected,
  ];
}

type View = { from: number; to: number };
export function compactMarks(
  marks: Mark[],
  bars: readonly Candle[],
  step: number,
  view?: View,
) {
  const shown = view
    ? bars.filter((b) => b.time >= view.from && b.time <= view.to)
    : bars;
  const visible = shown.length ? shown : bars;
  const priceSpan = visible.length
    ? Math.max(...visible.map((b) => b.high)) -
      Math.min(...visible.map((b) => b.low))
    : 0;
  // Conservative collision estimate from the visible price/time range.
  // Hide lower-priority text only; never move a label or its price geometry.
  const priceGap = priceSpan * 0.035;
  const timeGap = Math.max(
    step * 2,
    ((view?.to ?? visible.at(-1)?.time ?? 0) -
      (view?.from ?? visible[0]?.time ?? 0)) *
      0.07,
  );
  const priority = (m: Mark) =>
    /^(?:Angel One chart-only|Previous session|History )/.test(m.text)
      ? 0
      : /(?:TARGET HIT|SL HIT|AMBIGUOUS|TIME EXIT)$/.test(m.text)
        ? 1
        : /^(PD[HLC]|ORB [HL])$/.test(m.text)
          ? 1
          : /^(Support|Resistance|Supply zone|Demand zone)/.test(m.text)
            ? 2
            : /(?: entry ref|^Ref SL$|^Ref target$|^SL$|^Target$)/.test(m.text)
              ? 3
              : 4;
  const labels = marks
    .filter((m) => m.shape === "text")
    .sort((a, b) => priority(a) - priority(b));
  const kept: Mark[] = [];
  for (const label of labels) {
    const point = label.points[0]!;
    if (
      kept.some((other) => {
        const p = other.points[0]!;
        return (
          Math.abs(p.time - point.time) <= timeGap &&
          Math.abs(p.price - point.price) <= priceGap
        );
      })
    )
      continue;
    kept.push(label);
  }
  const geometry = marks.filter((m) => m.shape !== "text");
  const unique = new Set<string>();
  return [
    ...geometry.filter((mark) => {
      // If two horizontal references have identical bounds, keep one shape.
      // Different prices or time spans remain independent.
      const key = JSON.stringify([mark.shape, mark.points, mark.direction]);
      if (unique.has(key)) return false;
      unique.add(key);
      return true;
    }),
    ...kept,
  ];
}
