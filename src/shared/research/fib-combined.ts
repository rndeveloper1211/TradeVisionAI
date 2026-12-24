import { dayOpen, type Candle } from "../chart-strategies";
import { runAutoFibStrategy } from "./auto-fib";
import { bigBarEmaPresets, runBigBarEmaStrategy } from "./big-bar-ema";
import {
  collectV42Signals,
  createPulseTracker,
  evalPulseCandidate,
  evalRevCe,
  pulseMetrics,
  updatePulseTrade,
  type PendingPulse,
} from "./fib-pulse";
import { runFibV3, type FibV3Skipped, type FibV3Trade } from "./fib-v3";
import {
  combinedFibPulse,
  combo2FibV3,
  pineFibV3,
  type FibPulseConfig,
} from "./fib-v3-config";
import { orbProPresets, runOrbProStrategy } from "./orb-pro";

const driveEnd = 9 * 60 + 45;
const entryEnd = 15 * 60;

type Family =
  | "V4.2"
  | "PulseFibCe"
  | "Combo2"
  | "V3"
  | "AutoFib"
  | "ORB+"
  | "ORB"
  | "Levels"
  | "BigBar";

type Candidate = {
  family: Family;
  name: string;
  side: 1 | -1;
  stop: number;
  strong?: boolean;
};

const provenFamilies = new Set<Family>([
  "BigBar",
  "ORB+",
  "Combo2",
  "AutoFib",
  "PulseFibCe",
]);

const direction = (side: number) => (side === 1 ? "CE" : "PE");

// Each external indicator contributes only what was known at the confirmation close.
function collectExternal(
  bars: readonly Candle[],
  tick: number,
  config: FibPulseConfig,
) {
  const byClose = new Map<number, Candidate[]>();
  const add = (close: number, candidate: Candidate) => {
    const group = byClose.get(close) ?? [];
    if (
      !group.some(
        (c) => c.family === candidate.family && c.side === candidate.side,
      )
    )
      group.push(candidate);
    byClose.set(close, group);
  };

  for (const s of collectV42Signals(bars, 300, tick, config)) {
    add(s.confirmed, {
      family: "V4.2",
      name: s.tag === "FIB" ? "V4.2 FIB" : "V4.2 EMA",
      side: s.side,
      stop: s.stop,
      strong: s.tag === "FIB",
    });
  }

  for (const t of runFibV3(bars, 300, tick, combo2FibV3).trades) {
    add(t.confirmed, {
      family: "Combo2",
      name: "Combo2",
      side: t.side,
      stop: t.initialStop,
      strong: true,
    });
  }
  for (const t of [
    ...runFibV3(bars, 300, tick, pineFibV3).trades,
    ...runFibV3(bars, 300, tick).trades,
  ]) {
    add(t.confirmed, {
      family: "V3",
      name: "V3",
      side: t.side,
      stop: t.initialStop,
    });
  }

  const days = new Map<number, Candle[]>();
  for (const b of bars) {
    const day = dayOpen(b.time);
    if (!days.has(day)) days.set(day, []);
    days.get(day)!.push(b);
  }
  const sessions = [...days.values()];
  for (const [i, today] of sessions.entries()) {
    const yesterday = sessions[i - 1];
    if (!yesterday || yesterday.length !== 75) continue;
    const day = dayOpen(today[0]!.time);
    const fib = runAutoFibStrategy([...yesterday, ...today], day, 300);
    for (const s of fib.signals) {
      const name =
        s.kind === "Golden Zone Bounce"
          ? "GZ"
          : s.kind === "Fib Breakout"
            ? "BRK"
            : s.kind.slice(0, 3);
      add(s.confirmed, {
        family: "AutoFib",
        name,
        side: s.side,
        stop: s.stop,
        strong: true,
      });
    }
  }

  // Bound the multi-session indicator work on long charts using 4 warm-up sessions.
  for (let i = 0; i < sessions.length; i += 16) {
    const tape = sessions.slice(Math.max(0, i - 4), i + 16).flat();
    const from = sessions[i]![0]!.time;
    for (const [family, options] of [
      ["ORB+", orbProPresets.lowLoss.patch],
      ["ORB", {}],
      ["Levels", orbProPresets.intraday.patch],
    ] as const) {
      const orb = runOrbProStrategy(tape, 300, options);
      for (const s of orb.signals) {
        if (s.entryBarTime < from) continue;
        add(s.confirmed, {
          family,
          name:
            family === "Levels"
              ? s.setupKind === "PDL Support Bounce"
                ? "PDL"
                : "LVL"
              : family,
          side: s.side,
          stop: s.stop,
          strong:
            family === "ORB+" || s.grade === "A+" || s.highConviction,
        });
      }
    }
    const bigBar = runBigBarEmaStrategy(
      tape,
      300,
      bigBarEmaPresets.active.patch,
    );
    for (const s of bigBar.signals) {
      if (s.entryBarTime < from) continue;
      add(s.confirmed, {
        family: "BigBar",
        name: "BB",
        side: s.side,
        stop: s.stop,
        strong: s.grade === "A+" || s.highConviction,
      });
    }
  }

  return byClose;
}

export function runCombinedFib(
  bars: readonly Candle[],
  step: number,
  tick: number,
  p = combinedFibPulse,
) {
  if (step !== 300) throw Error("Select regular 5m candles for Combined Fib.");
  if (!Number.isFinite(tick) || tick <= 0)
    throw Error("Chart tick size is unavailable.");

  const externalByClose = collectExternal(bars, tick, p);
  const tracker = createPulseTracker(bars, step, tick, p.mEndTime);
  const trades: FibV3Trade[] = [];
  const skipped: FibV3Skipped[] = [];
  const events: { time: number; message: string }[] = [];
  const fibDone = new Set<1 | -1>();
  const cap = p.maxTr;
  const minRisk = Math.max(30, tick, 10 * p.cost);

  let pending: PendingPulse | undefined;
  let pendingFibCe: PendingPulse | undefined;
  let active: FibV3Trade | undefined;
  let reversalWatch = false;
  let driveDone = false;
  let entries = 0;
  let lastExit = -Infinity;
  let continuous = false;

  const roundStop = (side: 1 | -1, stop: number) =>
    (side === 1
      ? Math.floor(stop / tick + 1e-8)
      : Math.ceil(stop / tick - 1e-8)) * tick;

  for (const [i, b] of bars.entries()) {
    const s = tracker.stepBar(i, b);
    const { prev, newDay, gap, minute, end, fast, slow, atr, rsi, driveATR } = s;
    const { open, close } = b;
    continuous = s.continuous;
    events.length = 0;
    if (newDay) {
      entries = 0;
      driveDone = false;
      fibDone.clear();
      lastExit = -Infinity;
    }
    if (gap) {
      pending = undefined;
      pendingFibCe = undefined;
    }

    if (active) {
      updatePulseTrade(active, b, newDay, minute, p.cost);
      if (active.exit) {
        lastExit = i;
        active = undefined;
      }
    }

    const confirmed = b.time + step;
    const external = externalByClose.get(confirmed) ?? [];
    const early = minute < end && minute < driveEnd;
    const riskATR = early ? driveATR : atr;
    const ready = early || (Number.isFinite(rsi) && atr > 0);
    const cooling = i - lastExit <= 3;

    let setup = pending;
    const fibCeSetup = pendingFibCe;
    pending = undefined;
    pendingFibCe = undefined;
    reversalWatch = false;

    const skip = (list: readonly Candidate[], reason: string) => {
      if (!list.length) return;
      skipped.push({
        time: confirmed,
        setup: list.map((c) => c.name + " " + direction(c.side)).join(" / "),
        reason,
      });
      if (skipped.length > 100) skipped.shift();
    };

    if (!continuous || !ready || minute >= entryEnd || !prev) continue;
    if (active || entries >= cap) {
      skip(external, active ? "Trade open" : "Daily limit");
      continue;
    }

    // 1. Check REV CE against Combined Fib's own latest PE initial stop.
    const rev = evalRevCe(
      i,
      tick,
      s,
      tracker.width,
      tracker.body,
      p,
      trades.at(-1),
      lastExit,
      cooling,
    );
    reversalWatch = rev.watch;
    if (rev.setup) setup = rev.setup;

    // 2. Native Pulse entry (REV CE, OPEN drive, FIB PE, EMA 9/21).
    let entered = false;
    if (!(cooling && setup?.tag !== "REV") && setup) {
      const { side, stop, tag, level } = setup;
      const risk = side * (close - stop);
      const follows =
        side * (close - prev.close) > 0 && side * (close - open) > 0;
      const intact = side === 1 ? b.low > stop : b.high < stop;
      if (
        follows &&
        intact &&
        risk + 1e-8 >= minRisk &&
        risk <= p.maxATR * riskATR
      ) {
        const agreeing = external
          .filter((c) => c.side === side)
          .map((c) => c.name);
        active = {
          side,
          setup: tag + " " + direction(side),
          sources: [...new Set([tag, ...agreeing])],
          level,
          time: b.time,
          confirmed,
          entry: close,
          initialStop: stop,
          stop,
          t1: close + side * risk,
          t2: close + side * p.t2Mult * risk,
          labelPrice: side === 1 ? b.low : b.high,
        };
        trades.push(active);
        entries++;
        entered = true;
        if (tag === "OPEN") driveDone = true;
        if (tag === "FIB") fibDone.add(side);
        events.push({
          time: confirmed,
          message: active.setup + " signal | ENTRY " + close,
        });
      }
    }
    if (entered) continue;

    // 3. Multi-indicator confluence (V4.2, BigBar, ORB+, ORB, Levels, Combo2, V3, AutoFib, Pulse FIB CE).
    const allExternal = [...external];
    if (
      fibCeSetup &&
      p.useFib &&
      !fibDone.has(1) &&
      close > prev.close &&
      close > open &&
      b.low > fibCeSetup.stop
    ) {
      allExternal.push({
        family: "PulseFibCe",
        name: "FIB",
        side: 1,
        stop: fibCeSetup.stop,
        strong: true,
      });
    }

    if (cooling) {
      skip(allExternal, "Cooldown");
      continue;
    }

    if (allExternal.length && Number.isFinite(rsi) && atr > 0) {
      const valid = allExternal.flatMap((c) => {
        const stop = roundStop(c.side, c.stop);
        const risk = c.side * (close - stop);
        if (!(risk + 1e-8 >= minRisk && risk <= p.maxATR * atr)) return [];
        const aligned =
          c.side * (close - open) > 0 &&
          c.side * (fast - slow) > 0 &&
          c.side * (close - slow) > 0;
        const capExt = c.strong ? Math.max(p.maxExtATR, 3.5) : p.maxExtATR;
        const notOverExtended =
          c.side * (close - slow) <= capExt * atr &&
          (c.side === 1 ? rsi <= (c.strong ? 78 : 68) : rsi >= (c.strong ? 22 : 32));
        return aligned && notOverExtended ? [{ ...c, stop, risk }] : [];
      });

      if (!valid.length) {
        skip(allExternal, "Trend, exhaustion or risk limit");
      } else {
        const ce = valid.filter((c) => c.side === 1);
        const pe = valid.filter((c) => c.side === -1);
        if (ce.length && pe.length) {
          skip(allExternal, "Conflicting directions");
        } else {
          const group = ce.length ? ce : pe;
          const families = new Set(group.map((c) => c.family));
          const qualified =
            families.size >= 2 &&
            (families.size >= 3 ||
              group.some((c) => provenFamilies.has(c.family)));
          if (!qualified) {
            skip(allExternal, "Needs 2+ confirming indicators");
          } else {
            group.sort(
              (a, b) => Number(!!b.strong) - Number(!!a.strong) || a.risk - b.risk,
            );
            const best = group[0]!;
            active = {
              side: best.side,
              setup: best.name + " " + direction(best.side),
              sources: [...new Set(group.map((c) => c.name))],
              level: close,
              time: b.time,
              confirmed,
              entry: close,
              initialStop: best.stop,
              stop: best.stop,
              t1: close + best.side * best.risk,
              t2: close + best.side * p.t2Mult * best.risk,
              labelPrice: best.side === 1 ? b.low : b.high,
            };
            trades.push(active);
            entries++;
            entered = true;
            if (best.family === "PulseFibCe" || best.name === "V4.2 FIB")
              fibDone.add(best.side);
            events.push({
              time: confirmed,
              message:
                active.setup +
                (active.sources && active.sources.length > 1
                  ? " (" + active.sources.join(" + ") + ")"
                  : "") +
                " | ENTRY " +
                close,
            });
          }
        }
      }
    }
    if (entered) continue;

    // 4. Arm next-candle Pulse setup (plus optional FIB CE confluence candidate).
    pending = evalPulseCandidate(
      i,
      bars,
      tracker.ema,
      s,
      tracker.width,
      tracker.body,
      p,
      {
        early,
        driveDone,
        fibDone,
        allowFibCe: false,
      },
    );
    if (!early && p.useFib && !fibDone.has(1)) {
      const fibCandidate = evalPulseCandidate(
        i,
        bars,
        tracker.ema,
        s,
        tracker.width,
        tracker.body,
        { ...p, useEma: false },
        {
          early: false,
          driveDone,
          fibDone,
          allowFibCe: true,
        },
      );
      if (fibCandidate?.tag === "FIB" && fibCandidate.side === 1)
        pendingFibCe = fibCandidate;
    }
  }

  const lastBar = bars.at(-1)?.time ?? NaN;
  const lastClose = lastBar + step;
  const status = !continuous
    ? "Load continuous 5m candles from 09:15 IST"
    : (active
        ? (active.setup === "REV CE" ? "REV CE" : direction(active.side)) +
          " open"
        : pending
          ? pending.tag + " " + direction(pending.side) + " pending"
          : reversalWatch
            ? "REV CE watch · waiting for next close"
            : entries >= cap
              ? "Daily limit"
              : "Waiting for signal") +
      " · " +
      entries +
      "/" +
      cap +
      " this session";

  return {
    trades,
    levels: tracker.levels,
    ema: p.showFib ? tracker.ema : [],
    skipped,
    status,
    lastBar,
    lastClose,
    events,
    metrics: pulseMetrics(trades),
  };
}
