import { dayOpen, type Candle } from "../../shared/chart-strategies";
import { frame, rankedStructure } from "../../shared/research/chart-structure";
import { defaults } from "../../shared/research/config";
import { modules } from "../../shared/research/engine";
import type { IndRequest, IndSnapshot } from "../../shared/research/ind-chart";
import {
  dateOpen,
  sessionDate,
  settleSetup,
  summarizeTrades,
  tradeSignals,
  type BacktestReport,
  type BacktestTrade,
} from "../../shared/research/toolbar-backtest";
import {
  bySession,
  sessionCloses,
  toolbarRun,
} from "../browser/viewport-history";
import type { IndexScanner } from "./scanner";

const day = 86400,
  session = 22500;
export function chartRange(q: IndRequest, now: number) {
  const from = q.range ? dateOpen(q.range.from) : dayOpen(now) - 6 * day;
  const to = q.range ? dateOpen(q.range.to) : dayOpen(now);
  if (from <= 0 || to < from || to > dayOpen(now) || to - from >= 30 * day)
    throw Error("Choose 1–30 calendar days through today (IST).");
  return { from, to };
}

export function indPlan(
  q: IndRequest,
  minutes: Candle[],
  now: number,
  stopPoints: number,
  tick?: Candle,
): IndSnapshot {
  const { from, to } = chartRange(q, now);
  const primary = q.interval === 1 ? 1 : 5;
  const cutoff = now - 2;
  const groups = bySession(
    minutes.filter(
      (b) => b.time + 60 <= cutoff && b.time >= from && b.time < to + session,
    ),
  );
  const report: BacktestReport = {
    symbol: q.index,
    instrument: q.index,
    resolution: String(primary),
    from: sessionDate(from),
    to: sessionDate(to),
    coverage: [],
    trades: [],
    stats: [],
    bigBarChecks: q.layers.includes("bigbar") ? [] : undefined,
    markers: 0,
    risk: q.replay?.risk,
  };
  const signals: BacktestTrade[] = [],
    bars: Candle[] = [];
  let context: Candle[] = [];
  let developing: Candle | undefined;
  for (let open = from; open <= to; open += day) {
    const rows = groups.get(open) ?? [];
    const weekend = [0, 6].includes(new Date(open * 1000).getUTCDay());
    const complete = cutoff >= open + session;
    const valid = sessionCloses(rows, open, cutoff, 60);
    const status = weekend
      ? "weekend"
      : !complete
        ? "unfinished"
        : !rows.length
          ? "no-data"
          : valid
            ? "verified"
            : "incomplete";
    report.coverage.push({ date: sessionDate(open), status });
    if (weekend) continue;
    if (!valid) {
      if (!q.range && tick?.time === open && now >= open && now < open + 60)
        developing = tick;
      if (open < dayOpen(now)) context = [];
      continue;
    }
    context.push(...rows);
    bars.push(...frame(rows, 1, q.interval));
    if (!complete && !q.range && now < open + session) {
      const start =
        open + Math.floor(rows.length / q.interval) * q.interval * 60;
      const part = rows.filter((b) => b.time >= start);
      if (
        tick &&
        tick.time === start + part.length * 60 &&
        tick.time === Math.floor(now / 60) * 60
      )
        part.push(tick);
      if (part.length)
        developing = {
          time: start,
          open: part[0]!.open,
          close: part.at(-1)!.close,
          high: Math.max(...part.map((b) => b.high)),
          low: Math.min(...part.map((b) => b.low)),
        };
    }
    const tape = frame(rows, 1, primary);
    if (!tape.length || !q.layers.length) continue;
    const run = toolbarRun(
      tape,
      open,
      {
        type: "research",
        mode: "INDmoney",
        indices: [q.index],
        selected: [modules[0]!.name],
        settings: { ...defaults, primary },
        toolbar: true,
        precisionSweep: true,
        draw: false,
        follow: false,
        layers: q.layers,
        stopPoints,
      },
      q.index,
      report.bigBarChecks,
    );
    for (const s of run.signals) {
      if (
        !tradeSignals.some(
          ([key, name]) => q.layers.includes(key) && s.strategy === name,
        )
      )
        continue;
      const target =
        q.replay?.mode === "index"
          ? Number(
              (
                s.entry +
                s.side * Math.abs(s.entry - s.stop) * q.replay.risk.rewardRisk
              ).toFixed(2),
            )
          : s.target;
      const trade: BacktestTrade = {
        strategy: s.strategy,
        confirmed: s.confirmed,
        entry: s.entry,
        stop: s.stop,
        target,
        side: s.side,
        signalSpot: tape.find((b) => b.time === s.confirmed - primary * 60)
          ?.close,
        ...settleSetup(
          { ...s, target },
          tape,
          primary * 60,
          Math.min(cutoff, open + session),
        ),
      };
      signals.push(trade);
      if (complete) report.trades.push(trade);
    }
  }
  report.stats = summarizeTrades(report.trades, q.layers);
  const visible = frame(context, 1, q.interval);
  const zones = rankedStructure(visible, q.interval, context).map((z) => ({
    ...z,
    label: z.label?.replace(/ · IND$/, " · INDmoney"),
  }));
  return {
    bars,
    developing,
    signals,
    report,
    zones,
    asOf: now,
    socket: "History",
  };
}

export async function loadIndChart(
  q: IndRequest,
  scanner: IndexScanner,
  stop: number,
) {
  const now = Math.floor(Date.now() / 1000);
  const { from, to } = chartRange(q, now);
  const rows: Candle[] = [];
  if (q.replay?.mode === "option-premium") await scanner.verifyPremiumSession();
  if (q.range) {
    for (let start = from; start <= to && start < now - 2; start += 7 * day) {
      const end = Math.min(now - 2, to + session, start + 6 * day + session);
      const batch = await scanner.researchHistory([q.index], now, {
        from: start,
        to: end,
      });
      rows.push(
        ...(batch.get(q.index) ?? []).filter(
          (b) => b.time >= start && b.time + 60 <= end,
        ),
      );
    }
  } else {
    const result = await scanner.researchHistory([q.index], now);
    rows.push(...(result.get(q.index) ?? []));
  }
  if (!rows.length)
    throw Error(
      "No INDmoney candles. Check Index Scanner connection, index history ID and dates.",
    );
  const live = scanner.live(q.index);
  const data = indPlan(q, rows, now, stop, live.developing);
  if (!q.range) data.socket = live.socket;
  if (
    q.replay?.mode === "option-premium" &&
    data.report.coverage.some((c) => c.status === "verified")
  )
    data.report.premium = await scanner.historicalPremiumBacktest(
      data.report,
      q.replay.risk,
      q.layers,
    );
  return data;
}
