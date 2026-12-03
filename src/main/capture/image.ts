import type { Rect } from "../../shared/schemas/ipc";
export function fits(region: Rect, width: number, height: number, min = 24) {
  return (
    Object.values(region).every(Number.isInteger) &&
    region.x >= 0 &&
    region.y >= 0 &&
    region.width >= min &&
    region.height >= min &&
    region.x + region.width <= width &&
    region.y + region.height <= height
  );
}
export function contains(outer: Rect, inner: Rect) {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}
export function signature(bgra: Uint8Array) {
  const result = new Uint8Array(Math.floor(bgra.length / 4));
  for (let i = 0; i < result.length; i++)
    result[i] = Math.round(
      ((bgra[i * 4] ?? 0) +
        2 * (bgra[i * 4 + 1] ?? 0) +
        (bgra[i * 4 + 2] ?? 0)) /
        4,
    );
  return result;
}
export function similarity(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length || !a.length) return 0;
  let error = 0,
    changed = 0;
  for (let i = 0; i < a.length; i++) {
    const difference = Math.abs((a[i] ?? 0) - (b[i] ?? 0));
    error += difference;
    if (difference > 12) changed++;
  }
  return 1 - Math.max(error / (255 * a.length), changed / a.length);
}
export function blank(sample: Uint8Array) {
  return !sample.length || Math.max(...sample) - Math.min(...sample) < 5;
}
