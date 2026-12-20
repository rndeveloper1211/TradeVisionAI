import type { Send } from "../../services/desktop";
import type { Result } from "../../../shared/schemas/ipc";
import { orbDescription } from "../../../shared/research/toolbar-backtest";

export const strategies = [
  ["levels", "Daily Levels", "plotDailyLevels", "Previous session"],
  ["orb", "15m ORB", "scanOrb", orbDescription],
  ["fvg", "FVG", "scanFvg", "Selected timeframe"],
  [
    "bigbar",
    "Big Bar",
    "scanBigBar",
    "EMA 9 blue · EMA 15 orange · BB = large candle (1.8× median range, 70% body) · arrows = 10-bar breakout confirmed by next close",
  ],
  [
    "sweep",
    "Liquidity Sweep",
    "scanSweep",
    "10-bar sweep · reversal confirmation",
  ],
  ["scalp", "Morning Scalp", "scanScalp", "1m / 5m · 09:30–11:00 IST"],
  [
    "structure",
    "S/R & Zones",
    "scanStructure",
    "Confirmed swings and displacement-based supply/demand · closed candles",
  ],
] as const;
export type Layer = (typeof strategies)[number][0];
export const allLayers = strategies.map(([group]) => group);
export type Selection = { enabled: Layer[]; hidden: Layer[] };
export type VisibilityJob = {
  type: "toggleDrawings";
  group: Layer;
  visible: boolean;
  researchOnly?: boolean;
};
export function visibleLayers(selection: Selection) {
  return selection.enabled.filter((group) => !selection.hidden.includes(group));
}

// Queue the visibility work separately from the strategy selection. Hidden
// Hybrid layers still calculate; disabled layers never calculate.
export function selectionChange(
  current: Selection,
  next: Selection,
  hybrid: boolean,
  pending: Map<string, VisibilityJob>,
) {
  const before = visibleLayers(current);
  const after = visibleLayers(next);
  for (const group of allLayers) {
    if (before.includes(group) === after.includes(group)) continue;
    const key = (hybrid ? "research:" : "native:") + group;
    const visible = after.includes(group);
    // Hybrid shows only a freshly verified overlay, not a stale hidden shape.
    if (hybrid && visible) pending.delete(key);
    else
      pending.set(key, {
        type: "toggleDrawings",
        group,
        visible,
        researchOnly: hybrid,
      });
  }
}
type Keys = NonNullable<Extract<Result, { ok: true }>["liveKeys"]>;

// The main process permits one drawing operation at a time. Only commit
// successful updates so one unavailable indicator cannot starve the others.
export async function scanEnabled(
  enabled: readonly Layer[],
  current: Keys,
  previous: Partial<Record<Layer, string>>,
  send: Send,
  cancelled: () => boolean,
) {
  const failures: Layer[] = [];
  for (const [group, , type] of strategies) {
    if (cancelled()) break;
    const next = current[group];
    if (!next) {
      delete previous[group];
      continue;
    }
    if (!enabled.includes(group) || previous[group] === next) continue;
    const result = await send({ type });
    if (cancelled()) break;
    if (result.ok) previous[group] = next;
    else failures.push(group);
  }
  return failures;
}
