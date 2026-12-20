import {
  analyzeFiveMinuteBars,
  analyzeOpeningRange,
  morningScalps,
} from "./five-minute-patterns";
import { priceSignals } from "./price-action";
import { orbReversal, type BigBarCheck } from "../../shared/research/toolbar-backtest";
import { aggregate, high, low } from "../../shared/research/indicators";
import type { Request } from "../../shared/research/request";
import { evaluate, type Run, type Signal } from "../../shared/research/engine";
import { precisionDefaults } from "../../shared/research/config";
import { sweep } from "../../shared/research/structure";
import type { Index } from "../../shared/indices";
import { evidence, type Candidate } from "../../shared/daily-trade";
import { dayOpen } from "../../shared/chart-strategies";
import { marketStructure } from "../../shared/research/chart-structure";
import type { OrbCheck } from "./orb-reversals";

// Use the same closed series for the chart layers, reference levels and scoring.
export function chartSetups(run: Run, req: Request, checks?: BigBarCheck[], orbChecks?: OrbCheck[]) {
  const bars = run.today,
    last = bars.at(-1),
    first = bars[0];
  if (!last || !first || !req.layers) return;
  const step = req.settings.primary * 60,
    now = last.time + step,
    stopPoints = req.stopPoints ?? 8;
  const enabled = req.layers;
  if (req.toolbar || (enabled.length === 1 && enabled[0] === "scalp")) {
    run.signals = [];
    run.zones = [];
    if (req.toolbar) run.status = [];
  }
  function signal(
    strategy: string,
    time: number,
    long: boolean,
    entry: number,
    stop: number,
    target: number,
    note?: string,
  ) {
    const side = long ? 1 : -1;
    if (
      time > now ||
      time <= first!.time ||
      !(
        side * (entry - stop) > 0 &&
        side * (target - entry) > 0 &&
        Math.min(entry, stop, target) > 0
      )
    )
      return;
    run.signals.push({
      strategy,
      side,
      entry,
      stop,
      target,
      confirmed: time,
      detected: time,
      version: "chart-1.0",
      ...(note ? { note } : {}),
    });
  }
  function level(name: string, price: number, from: number) {
    run.zones.push({ name, low: price, high: price, from, to: last!.time });
  }
  if (enabled.includes("levels") && bars.length > 2) {
    if (!run.zones.some((z) => z.name === "PDH / PDL")) {
      const priorEnd = run.bars.filter((b) => b.time < first.time).at(-1);
      if (priorEnd) {
        const prior = run.bars.filter(
          (b) => b.time <= priorEnd.time && b.time > priorEnd.time - 22500,
        );
        let previousOpen = dayOpen(first.time) - 86400;
        while ([0, 6].includes(new Date(previousOpen * 1000).getUTCDay()))
          previousOpen -= 86400;
        if (
          prior.length * step === 22500 &&
          prior.every((b, j) => b.time === previousOpen + j * step)
        ) {
          run.zones.push({
            name: "PDH / PDL",
            high: high(prior),
            low: low(prior),
            from: first.time,
            to: last.time,
          });
          level("PDC", priorEnd.close, first.time);
        }
      }
    }
  }
  if (enabled.includes("structure"))
    run.zones.push(...marketStructure(bars, now, step));
  else if (!req.toolbar && enabled.includes("levels"))
    run.zones.push(
      ...marketStructure(bars, now, step).filter((z) => z.high === z.low),
    );
  if (enabled.includes("orb") && 300 % step === 0) {
    const attempts: OrbCheck[] | undefined = req.confirmOrb ? [] : undefined;
    const range = analyzeOpeningRange(
      aggregate(bars, 5, req.settings.primary),
      now,
      attempts,
    );
    if (range) {
      if (!run.zones.some((z) => z.name === "ORB"))
        run.zones.push({
          name: "ORB",
          from: first.time,
          to: last.time,
          high: range.high,
          low: range.low,
        });
      const b = range.breakout;
      if (attempts) {
        orbChecks?.push(...attempts);
        for (const confirmed of attempts) {
          if (!confirmed.trade) continue;
          const { entry, stop, target } = confirmed.trade;
          signal(
            "15m ORB",
            confirmed.to + 300,
            confirmed.side === 1,
            entry,
            stop,
            target,
            confirmed.trade.pattern,
          );
        }
      } else if (b) {
        const long = b.direction === "bullish";
        signal(
          "15m ORB",
          b.time + 300,
          long,
          b.entry,
          long ? range.low : range.high,
          b.target15,
        );
      }
      for (const r of range.reversals ?? []) {
        signal(
          orbReversal,
          r.time + 300,
          r.side === 1,
          r.entry,
          r.stop,
          r.target,
          r.pattern,
        );
      }
    }
  }
  if (enabled.includes("fvg")) {
    const { patterns } = analyzeFiveMinuteBars(bars, now, step);
    for (const { gap, end, retest, confirmation: b } of patterns) {
      const long = gap.direction === "bullish";
      run.zones.push({
        name: "FVG",
        from: gap.formed,
        to: end ?? last.time,
        high: gap.high,
        low: gap.low,
        side: long ? 1 : -1,
        state:
          end !== undefined ? "invalidated" : retest ? "mitigated" : "fresh",
      });
      if (b) {
        const stop = long ? gap.low : gap.high;
        signal(
          "FVG",
          b.time + step,
          long,
          b.close,
          stop,
          b.close + (b.close - stop) * req.settings.targetR,
        );
      }
    }
  }
  for (const mode of ["bigbar", "sweep", "scalp"] as const) {
    if (
      !enabled.includes(mode) ||
      (mode === "scalp" && step !== 60 && step !== 300)
    )
      continue;
    if (mode === "sweep" && req.precisionSweep) {
      const primary = req.settings.primary;
      if (primary !== 1 && primary !== 5) continue;
      const replay = evaluate(
        bars,
        now,
        { ...precisionDefaults, primary },
        [sweep.name],
        primary,
      );
      for (const s of replay.signals) {
        if (!s.breakout) continue;
        run.signals.push({
          ...s,
          execution: undefined,
          strategy: "Liquidity Sweep",
          version: "precision-1",
        });
      }
      run.zones.push(
        ...replay.zones.filter(
          (z) =>
            z.name === "Liquidity sweep" ||
            z.name === "Equal level sweep" ||
            z.name === "CHoCH",
        ),
      );
      continue;
    }
    const hits =
      mode === "scalp"
        ? morningScalps(bars, now, step, stopPoints)
        : priceSignals(mode, bars, step, now, stopPoints, req.mode === "INDmoney", checks);
    for (const b of hits) {
      const long = b.side === "Long";
      signal(
        mode === "bigbar"
          ? "Big Bar"
          : mode === "sweep"
            ? "Liquidity Sweep"
            : "Morning Scalp",
        b.time,
        long,
        b.entry,
        b.stop,
        b.t2,
      );
      if (mode === "sweep") {
        const setup = bars.find((x) => x.time === b.time - 2 * step);
        if (setup) {
          const price = long ? setup.low : setup.high;
          const outcome = bars.find(
            (row) =>
              row.time >= b.time &&
              (long
                ? row.low <= b.stop || row.high >= b.t2
                : row.high >= b.stop || row.low <= b.t2),
          );
          run.zones.push({
            name: "Liquidity sweep",
            low: price,
            high: price,
            from: setup.time,
            to: outcome?.time ?? last.time,
            side: long ? 1 : -1,
            state: outcome
              ? (long ? outcome.low <= b.stop : outcome.high >= b.stop)
                ? "invalidated"
                : "expired"
              : "fresh",
          });
        }
      }
    }
  }
  // Multiple overlapping FVGs can confirm on one candle. A strategy gets
  // one direction per close; conflicting directions are not actionable.
  if (req.toolbar) {
    const groups = new Map<string, Signal[]>();
    for (const s of run.signals) {
      const k = `${s.strategy}/${s.confirmed}`;
      groups.set(k, [...(groups.get(k) ?? []), s]);
    }
    run.signals = [...groups.values()].flatMap((group) =>
      group.every((s) => s.side === group[0]!.side) ? [group[0]!] : [],
    );
  }
  run.signals.sort((a, b) => a.confirmed - b.confirmed);
}
export function candidates(run: Run, index: Index, req: Request): Candidate[] {
  const minutes = req.settings.primary;
  const time = (run.today.at(-1)?.time ?? 0) + minutes * 60;
  return run.signals
    .filter((s) => s.confirmed === time)
    .map((s: Signal) => ({
      index,
      minutes,
      time,
      source: req.mode,
      validation: "Verified",
      version: s.version,
      strategy: s.strategy,
      entry: s.entry,
      stop: s.stop,
      target: s.target,
      direction: s.side === 1 ? "Long" : "Short",
      ...evidence(
        run.bars,
        minutes,
        req.settings.higher,
        s.side,
        Math.abs(s.entry - s.stop),
      ),
    }));
}
