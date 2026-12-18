import { dayOpen, type Candle } from "../chart-strategies";
import {
  defaultMarketConfig,
  evaluateMarketIntelligence,
  fromResearchSignal,
  type IntelligenceState,
} from "../market-intelligence";
import { parameters, type Settings } from "./config";
import type { Report } from "./request";
import { aggregate } from "./indicators";

export type Review = ReturnType<typeof evaluateMarketIntelligence>;
export class ResearchStream {
  private previous?: IntelligenceState;
  private key = "";
  private last?: Review;
  review(report: Report, p: Settings, replay?: Candle[]) {
    const { run, index, asOf } = report;
    if (!run || report.issue) return;
    if (run.instrumentId !== undefined && run.instrumentId !== index)
      throw Error("Research instrument mismatch");
    if (
      run.settingsKey !== undefined &&
      run.settingsKey !== JSON.stringify(parameters.parse(p))
    )
      throw Error("Research settings mismatch");
    const minutes = replay ?? report.minutes;
    const baseMinutes = minutes ? 1 : p.primary;
    const candles = minutes ?? run.bars;
    const step = p.primary * 60,
      open = dayOpen(asOf);
    const decision = open + Math.floor((asOf - open) / step) * step;
    const stream = JSON.stringify([
      index,
      open,
      baseMinutes,
      p,
      run.status.map((s) => s.strategy),
      !!replay,
    ]);
    if (this.key !== stream || decision < (this.last?.decisionSec ?? 0)) {
      this.previous = undefined;
      this.last = undefined;
      this.key = stream;
    }
    const config = {
      ...defaultMarketConfig,
      primaryMinutes: p.primary,
      lowerMinutes: p.confirmation,
      higherMinutes: p.higher,
    };
    const spot = {
      kind: "SPOT_INDEX" as const,
      instrumentId: index,
      baseMinutes,
      candles,
      volumeReliability: "UNAVAILABLE" as const,
    };
    const evaluateAt = (t: number, at: number) =>
      evaluateMarketIntelligence({
        spot,
        config,
        asOfSec: at,
        researchSettings: p,
        previous: this.previous,
        signals: run.signals
          .filter((s) => s.confirmed === t && !s.version.startsWith("chart-"))
          .map((s) => fromResearchSignal(s, index, p.primary)),
      });
    if (
      asOf - decision > config.maxDecisionLagSec ||
      asOf < open ||
      asOf > open + 22500
    ) {
      return evaluateAt(decision, asOf);
    }
    if (minutes && !replay) {
      const primary = new Map(run.bars.map((b) => [b.time, b]));
      if (decision > open && !primary.has(decision - step))
        throw Error("Missing primary candle");
      for (const b of aggregate(minutes, p.primary)) {
        if (b.time + step > decision) continue;
        const ref = primary.get(b.time);
        if (
          ref &&
          (["open", "high", "low", "close"] as const).some(
            (k) => Math.abs(b[k] - ref[k]) > 1e-6,
          )
        )
          throw Error("Primary and minute OHLC disagree");
      }
    }
    if (
      this.last?.decisionSec === decision &&
      (replay || !this.last.regimeState.unavailable)
    ) {
      if (
        !replay &&
        !candles.some((b) => b.time === decision - baseMinutes * 60)
      )
        throw Error("Missing latest candle");
      return this.last;
    }
    // Reconstruct skipped replay boundaries using only data available at each close.
    const start = replay
      ? Math.min(decision, (this.last?.decisionSec ?? open) + step)
      : decision;
    for (let t = start; t <= decision; t += step) {
      this.last = evaluateAt(t, t === decision ? asOf : t);
      this.previous = this.last.nextState;
    }
    return this.last;
  }
}
