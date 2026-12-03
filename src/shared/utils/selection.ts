import type { Rect } from "../schemas/ipc";
export type Point = { x: number; y: number };
export type DragMode = "draw" | "move" | "nw" | "ne" | "se" | "sw";
const clamp = (n: number, min: number, max: number) =>
  Math.min(Math.max(n, min), max);
export function editRegion(
  bounds: Rect,
  initial: Rect,
  anchor: Point,
  cursor: Point,
  mode: DragMode,
): Rect {
  const x = clamp(Math.round(cursor.x), 0, bounds.width),
    y = clamp(Math.round(cursor.y), 0, bounds.height);
  if (mode === "draw")
    return {
      x: Math.min(anchor.x, x),
      y: Math.min(anchor.y, y),
      width: Math.abs(x - anchor.x),
      height: Math.abs(y - anchor.y),
    };
  if (mode === "move")
    return {
      ...initial,
      x: clamp(initial.x + x - anchor.x, 0, bounds.width - initial.width),
      y: clamp(initial.y + y - anchor.y, 0, bounds.height - initial.height),
    };
  const left = mode.endsWith("w")
    ? clamp(initial.x + x - anchor.x, 0, initial.x + initial.width - 24)
    : initial.x;
  const top = mode.startsWith("n")
    ? clamp(initial.y + y - anchor.y, 0, initial.y + initial.height - 24)
    : initial.y;
  const right = mode.endsWith("e")
    ? clamp(initial.x + initial.width + x - anchor.x, left + 24, bounds.width)
    : initial.x + initial.width;
  const bottom = mode.startsWith("s")
    ? clamp(initial.y + initial.height + y - anchor.y, top + 24, bounds.height)
    : initial.y + initial.height;
  return { x: left, y: top, width: right - left, height: bottom - top };
}
