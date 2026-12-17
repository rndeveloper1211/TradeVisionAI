// Monetary values are safe integer paise; exact arithmetic uses BigInt.
export function integer(
  value: number,
  name: string,
  minimum = Number.MIN_SAFE_INTEGER,
): number {
  if (!Number.isSafeInteger(value) || value < minimum)
    throw new RangeError(name);
  return value;
}
export const positive = (value: number, name: string) =>
  integer(value, name, 1);
export const nonnegative = (value: number, name: string) =>
  integer(value, name, 0);
export function safe(value: bigint, name = "unsafe integer result"): number {
  if (
    value > BigInt(Number.MAX_SAFE_INTEGER) ||
    value < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    throw new RangeError(name);
  }
  return Number(value);
}
export function add(a: number, b: number): number {
  return safe(BigInt(integer(a, "a")) + BigInt(integer(b, "b")));
}
export function sum(values: readonly number[]): number {
  return safe(
    values.reduce((total, v) => total + BigInt(integer(v, "value")), 0n),
  );
}
export function ceilDiv(n: bigint, d: bigint): bigint {
  if (n < 0n || d <= 0n) throw new RangeError("ceilDiv");
  return (n + d - 1n) / d;
}
export function roundedMean(values: readonly number[]): number | null {
  if (!values.length) return null;
  const total = values.reduce(
    (acc, v) => acc + BigInt(integer(v, "value")),
    0n,
  );
  const sign = total < 0n ? -1n : 1n;
  const n = BigInt(values.length);
  return safe(sign * ((sign * total * 2n + n) / (2n * n)));
}
export function nonblank(value: string, name: string): string {
  if (typeof value !== "string" || !value.trim()) throw new RangeError(name);
  return value;
}
