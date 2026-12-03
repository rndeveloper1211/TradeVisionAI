import type { WindowBounds, WorkspacePreferences } from "../schemas/workspace";

export const windowMinimum = { width: 640, height: 380 };

export function fitWindow(
  bounds: WindowBounds,
  workArea: WindowBounds,
): WindowBounds {
  const width = Math.min(
    workArea.width,
    Math.max(windowMinimum.width, bounds.width),
  );
  const height = Math.min(
    workArea.height,
    Math.max(windowMinimum.height, bounds.height),
  );
  return {
    x: Math.max(
      workArea.x,
      Math.min(bounds.x, workArea.x + workArea.width - width),
    ),
    y: Math.max(
      workArea.y,
      Math.min(bounds.y, workArea.y + workArea.height - height),
    ),
    width,
    height,
  };
}

export function sameBounds(a: WindowBounds | null, b: WindowBounds | null) {
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.x === b.x &&
      a.y === b.y &&
      a.width === b.width &&
      a.height === b.height)
  );
}

export type WindowInsets = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};
export const noInsets: WindowInsets = { left: 0, top: 0, right: 0, bottom: 0 };

export function visibleWindowInsets(
  content: WindowBounds,
  area: WindowBounds,
): WindowInsets {
  const left = Math.max(0, area.x - content.x),
    top = Math.max(0, area.y - content.y);
  const right = Math.max(0, content.x + content.width - area.x - area.width);
  const bottom = Math.max(0, content.y + content.height - area.y - area.height);
  if (
    content.width - left - right < windowMinimum.width / 2 ||
    content.height - top - bottom < windowMinimum.height / 2
  )
    return noInsets;
  return { left, top, right, bottom };
}
export function chartBounds(
  {
    left,
    top,
    right,
    bottom,
  }: { left: number; top: number; right: number; bottom: number },
  width: number,
  height: number,
): WindowBounds | null {
  const x = Math.max(0, Math.ceil(left));
  const y = Math.max(0, Math.ceil(top));
  const chartWidth = Math.min(width, Math.floor(right)) - x;
  const chartHeight = Math.min(height, Math.floor(bottom)) - y;
  return chartWidth > 0 && chartHeight > 0
    ? { x, y, width: chartWidth, height: chartHeight }
    : null;
}

export function preferredAnalysisWidth(prefs: WorkspacePreferences) {
  return prefs[
    prefs.mode === "chart"
      ? "chartWidth"
      : prefs.mode === "analysis"
        ? "focusedWidth"
        : "analysisWidth"
  ];
}
