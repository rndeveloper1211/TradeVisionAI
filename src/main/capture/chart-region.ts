import type { Rect } from "../../shared/schemas/ipc";

export type RegionReason =
  | "outside"
  | "gap"
  | "overlay"
  | "control"
  | "login"
  | "payment"
  | "account"
  | "order"
  | "dialog"
  | "frame";
export type RegionIssue = {
  reason: RegionReason;
  boundary: Rect;
  edges?: ("left" | "top" | "right" | "bottom")[];
  overlay?: OverlayDiagnostic;
};
export type OverlayDiagnostic = {
  tag: string;
  className: string;
  boundary: Rect;
  frame: "top document" | "verified chart iframe";
  coordinateSpace: "viewport-relative DIP";
  reason:
    | "unrecognized chart element"
    | "element in front of chart iframe"
    | "verified passive legend label";
};
export type Exclusion = Pick<RegionIssue, "reason" | "boundary" | "overlay">;
export type RegionMeasurement = {
  boundary: Rect;
  region: Rect | null;
  issue?: RegionIssue;
};

// Serialized with the isolated-world probe. Keep this function self-contained.
export function measureChartRegion(
  parts: Rect[],
  exclusions: Exclusion[],
  plot: Rect,
  requested?: Rect,
): RegionMeasurement {
  // Recompose edges without floating-point slivers between adjacent pieces.
  const edge = (n: number) => Math.round(n * 1_000_000) / 1_000_000;
  const right = (r: Rect) => edge(r.x + r.width),
    bottom = (r: Rect) => edge(r.y + r.height);
  const overlaps = (a: Rect, b: Rect) =>
    a.x < right(b) && right(a) > b.x && a.y < bottom(b) && bottom(a) > b.y;
  const contains = (a: Rect, b: Rect) =>
    a.x <= b.x && a.y <= b.y && right(a) >= right(b) && bottom(a) >= bottom(b);
  const x = Math.min(...parts.map((r) => r.x)),
    y = Math.min(...parts.map((r) => r.y));
  const boundary = {
    x,
    y,
    width: Math.max(...parts.map(right)) - x,
    height: Math.max(...parts.map(bottom)) - y,
  };
  const blockers = exclusions.filter((r) => overlaps(boundary, r.boundary));
  const failure = (issue: RegionIssue) => ({ boundary, region: null, issue });
  const keys = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);
  if (requested) {
    const blocker = blockers.find((b) => overlaps(b.boundary, requested));
    if (blocker) return failure(blocker);
    const edges: NonNullable<RegionIssue["edges"]> = [];
    if (requested.x < x) edges.push("left");
    if (requested.y < y) edges.push("top");
    if (right(requested) > right(boundary)) edges.push("right");
    if (bottom(requested) > bottom(boundary)) edges.push("bottom");
    if (edges.length) return failure({ reason: "outside", boundary, edges });
  }

  const range = requested ?? boundary;
  const components = [...parts, ...blockers.map((b) => b.boundary)].filter(
    (r) => overlaps(range, r),
  );
  const xs = keys([
    range.x,
    right(range),
    ...components.flatMap((r) => [
      Math.max(range.x, r.x),
      Math.min(right(range), right(r)),
    ]),
  ]);
  const ys = keys([
    range.y,
    bottom(range),
    ...components.flatMap((r) => [
      Math.max(range.y, r.y),
      Math.min(bottom(range), bottom(r)),
    ]),
  ]);
  const columns = xs.length - 1;
  const rows = ys.length - 1;
  const allowed: boolean[][] = [];
  for (let row = 0; row < rows; row++) {
    const strip: boolean[] = [];
    for (let col = 0; col < columns; col++) {
      const cell = {
        x: xs[col]!,
        y: ys[row]!,
        width: xs[col + 1]! - xs[col]!,
        height: ys[row + 1]! - ys[row]!,
      };
      const safe =
        parts.some((piece) => contains(piece, cell)) &&
        !blockers.some((b) => overlaps(b.boundary, cell));
      if (!safe && requested) return failure({ reason: "gap", boundary: cell });
      strip.push(safe);
    }
    allowed.push(strip);
  }
  if (requested) return { boundary, region: requested };

  let region: Rect | null = null,
    area = 0;
  for (let top = 0; top < rows; top++) {
    const valid = Array<boolean>(columns).fill(true);
    for (let row = top; row < rows; row++) {
      let first = -1;
      for (let col = 0; col <= columns; col++) {
        valid[col] = !!valid[col] && !!allowed[row]?.[col];
        if (valid[col]) {
          if (first === -1) first = col;
          continue;
        }
        if (first === -1) continue;
        const candidate = {
          x: xs[first]!,
          y: ys[top]!,
          width: xs[col]! - xs[first]!,
          height: ys[row + 1]! - ys[top]!,
        };
        const size = candidate.width * candidate.height;
        if (
          candidate.width >= 24 &&
          candidate.height >= 24 &&
          size > area &&
          overlaps(plot, candidate)
        ) {
          region = candidate;
          area = size;
        }
        first = -1;
      }
    }
  }
  return {
    boundary,
    region,
    ...(!region && blockers[0] ? { issue: blockers[0] } : {}),
  };
}
