import { parameters, type Settings } from "../research/config";
import { modules } from "../research/engine";
import type { ResearchVariant } from "../risk";
import { nonblank, positive } from "../risk/money";
import type { Candidate, ParameterValue } from "./types";

export type ParameterAxis = Readonly<{
  key: keyof Settings;
  values: readonly ParameterValue[];
}>;
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export function parameterGrid(
  input: Readonly<{
    strategy: string;
    base: Settings;
    axes: readonly ParameterAxis[];
    risk: ResearchVariant;
    maxCandidates: number;
  }>,
): Candidate[] {
  positive(input.maxCandidates, "max candidates");
  if (input.maxCandidates > 10000) throw new RangeError("grid work cap");
  if (!modules.some((m) => m.name === input.strategy))
    throw new RangeError("unknown strategy");
  nonblank(input.risk.id, "risk ID");
  const base = parameters.parse(input.base);
  const axes = [...input.axes].sort((a, b) => compare(a.key, b.key));
  let size = 1n;
  const seen = new Set<string>();
  for (const axis of axes) {
    if (
      !Object.hasOwn(base, axis.key) ||
      axis.key === "costPoints" ||
      axis.key === "slippagePoints" ||
      seen.has(axis.key) ||
      !axis.values.length ||
      new Set(axis.values).size !== axis.values.length ||
      axis.values.some(
        (v) =>
          typeof v !== typeof base[axis.key] ||
          (typeof v === "number" && !Number.isFinite(v)),
      )
    )
      throw new RangeError("invalid or duplicate parameter axis");
    seen.add(axis.key);
    size *= BigInt(axis.values.length);
    if (size > BigInt(input.maxCandidates))
      throw new RangeError("parameter grid exceeds cap");
  }
  let rows: Record<string, ParameterValue>[] = [{}];
  for (const axis of axes)
    rows = rows.flatMap((row) =>
      axis.values.map((v) => ({ ...row, [axis.key]: v })),
    );
  return rows.map((coordinates) => ({
    id: JSON.stringify([input.strategy, input.risk.id, coordinates]),
    strategy: input.strategy,
    settings: parameters.parse({ ...base, ...coordinates }),
    risk: structuredClone(input.risk),
    coordinates,
  }));
}
