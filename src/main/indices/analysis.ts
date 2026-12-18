import { session } from "../browser/indstocks";
import { direction } from "../browser/price-action";
import type { Bar, Index, Options, Signal } from "../../shared/indices";

export function clean(bars: Bar[], now: number) {
  const byTime = new Map<number, Bar>();
  const conflicts = new Set<number>();
  for (const b of bars) {
    const { time, open, high, low, close } = b;
    const s = session(time);
    if (
      !Number.isSafeInteger(time) ||
      time % 60 ||
      time < s.open ||
      time >= s.end ||
      time + 60 > now ||
      ![open, high, low, close].every((v) => Number.isFinite(v) && v > 0) ||
      high < Math.max(open, close) ||
      low > Math.min(open, close)
    )
      continue;
    const old = byTime.get(time);
    if (
      old &&
      (old.open !== open ||
        old.high !== high ||
        old.low !== low ||
        old.close !== close ||
        old.volume !== b.volume)
    )
      conflicts.add(time);
    byTime.set(time, b);
  }
  return [...byTime.values()]
    .filter((b) => !conflicts.has(b.time))
    .sort((a, b) => a.time - b.time);
}
export function parseHistory(csv: string, now: number) {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  if (
    header?.trim().toLowerCase() !== "time,open,high,low,close" ||
    lines.length > 15000
  )
    throw Error(
      "Use time,open,high,low,close and up to 15,000 one-minute rows.",
    );
  const bars = clean(
    lines.map((line) => {
      const values = line.split(",").map(Number);
      const [time, open, high, low, close] = values;
      return {
        time: values.length === 5 ? time! : NaN,
        open: open!,
        high: high!,
        low: low!,
        close: close!,
      };
    }),
    now,
  );
  if (!bars.length || bars.length !== lines.length)
    throw Error(
      "Invalid, duplicate or unfinished candle. Use Unix seconds and regular IST session bars.",
    );
  return bars;
}
export function aggregate(bars: Bar[], minutes: number) {
  const result: Bar[] = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]!,
      s = session(b.time);
    if ((b.time - s.open) % (minutes * 60)) continue;
    const count = Math.min(minutes, (s.end - b.time) / 60);
    const last = bars[i + count - 1];
    if (!last || last.time !== b.time + (count - 1) * 60) continue;
    const group = bars.slice(i, i + count);
    result.push({
      ...(group.every((v) => v.volume !== undefined)
        ? { volume: group.reduce((n, v) => n + v.volume!, 0) }
        : {}),
      time: b.time,
      open: b.open,
      close: last.close,
      high: Math.max(...group.map((v) => v.high)),
      low: Math.min(...group.map((v) => v.low)),
    });
    i += count - 1;
  }
  return result;
}
export function clockTime(open: number, hhmm: string) {
  return (
    open + Number(hhmm.slice(0, 2)) * 3600 + Number(hhmm.slice(3)) * 60 - 33300
  );
}
export function inSession(now: number, o: Options) {
  const { open } = session(now);
  return now >= clockTime(open, o.start) && now < clockTime(open, o.end);
}
export function analyze(
  index: Index,
  minutes: Bar[],
  o: Options,
  historical: boolean,
) {
  const signals: Signal[] = [];
  const primary = aggregate(minutes, o.primary);
  const last = primary.at(-1),
    prev = primary.at(-2);
  const none = { signals, status: "Data Unavailable" };
  if (!last || !prev) return { ...none, note: "Need more closed candles" };
  const { open, end } = session(last.time);
  const time = Math.min(last.time + o.primary * 60, end);
  const source = minutes.filter((b) => b.time < time);
  const confirm = [...o.confirm, o.higher].map((n) => {
    const expected = open + Math.floor((time - open) / (n * 60)) * n * 60;
    const bar = aggregate(source, n).at(-1);
    if (
      !bar ||
      bar.time < open ||
      Math.min(bar.time + n * 60, end) !== (time === end ? end : expected)
    )
      return;
    return Math.sign(bar.close - bar.open);
  });
  const trend = confirm.at(-1);
  const base = {
    signals,
    trend:
      trend === undefined
        ? "—"
        : trend > 0
          ? "Up"
          : trend < 0
            ? "Down"
            : "Flat",
    structure:
      last.high > prev.high && last.low > prev.low
        ? "Higher high / low"
        : last.low < prev.low && last.high < prev.high
          ? "Lower high / low"
          : "Range",
  };
  if (confirm.includes(undefined))
    return { ...base, ...none, note: "Waiting for aligned confirmation bars" };
  const recent = primary.slice(-12);
  if (
    recent.length < 12 ||
    recent.some((b, j) => {
      if (!j) return false;
      const prev = recent[j - 1]!;
      const end = session(prev.time).end;
      return (
        Math.min(prev.time + o.primary * 60, end) !== b.time &&
        !(prev.time + o.primary * 60 >= end && b.time === session(b.time).open)
      );
    })
  )
    return { ...base, ...none, note: "Need 12 complete trading bars" };
  const prior = recent.slice(0, 10);
  for (const strategy of o.strategies) {
    const side =
      strategy === "Range breakout"
        ? last.close > Math.max(...recent.slice(0, -1).map((b) => b.high))
          ? 1
          : last.close < Math.min(...recent.slice(0, -1).map((b) => b.low))
            ? -1
            : 0
        : direction(
            strategy === "Big Bar" ? "bigbar" : "sweep",
            prior,
            prev,
            last,
          );
    if (!side || confirm.some((d) => d !== side)) continue;
    const entry = last.close;
    const stop =
      o.stop === "Points"
        ? entry - side * o.stopPoints
        : side > 0
          ? Math.min(prev.low, last.low)
          : Math.max(prev.high, last.high);
    const risk = Math.abs(entry - stop);
    const reward = o.target === "Points" ? o.targetPoints : o.rr * risk;
    const target = entry + side * reward;
    if (risk <= 0 || stop <= 0 || target <= 0 || reward / risk + 1e-9 < o.rr)
      continue;
    signals.push({
      index,
      time,
      strategy,
      entry,
      stop,
      target,
      ratio: reward / risk,
      direction: side > 0 ? "Long" : "Short",
      historical,
      minutes: o.primary,
    });
  }
  return {
    ...base,
    status: signals.length ? "Setup Detected" : "No Valid Setup",
  };
}
