import { z } from "zod";
import type { Bar } from "./indices";
import type { Candidate } from "./algo";
import type { Trade, PremiumSettings } from "./premium";
import {
  advancePaperTrade,
  candleCloseSec,
  validateDailyRiskState,
  closePaperTradeAtQuote,
  defaultTradeConfig,
  initialStop,
  openPaperTrade,
  reservePaperEntry,
  tradeExposure,
  updateRiskPosition,
  validatePremiumCandle,
  type DailyRiskState,
  type PaperTradeState,
  type PremiumCandle,
  type StopMethod,
  type TrailingMethod,
} from "./risk";

const amount = z.number().positive().max(1e9).multipleOf(0.01);
const count = z.number().int().positive().max(10000);
export const riskSettings = z.object({
  capital: amount,
  percent: amount.max(100),
  dailyLoss: amount,
  trades: count,
  streak: count,
  cooldown: z.number().int().min(0).max(1440),
  stop: z.enum(["FIXED", "ATR", "SWING", "VOLATILITY"]),
  trail: z.enum(["OFF", "FIXED", "ATR", "STEP"]),
  breakEven: z.boolean(),
  period: count,
  multiplier: amount.max(100),
  referenceAtr: amount,
  pivot: count,
  buffer: amount,
  distance: amount,
});
export type RiskSettings = z.infer<typeof riskSettings>;
export const riskDefaults: RiskSettings = {
  capital: 100000,
  percent: 1,
  dailyLoss: 2000,
  trades: 5,
  streak: 3,
  cooldown: 5,
  stop: "FIXED",
  trail: "OFF",
  breakEven: false,
  period: 14,
  multiplier: 1.5,
  referenceAtr: 5,
  pivot: 3,
  buffer: 0.1,
  distance: 3,
};
const paise = (v: number) => Math.round(v * 100);
function candle(contractId: string, b: Bar): PremiumCandle {
  return {
    kind: "OPTION_PREMIUM",
    contractId,
    openSec: b.time,
    durationSec: 60,
    openPaise: paise(b.open),
    highPaise: paise(b.high),
    lowPaise: paise(b.low),
    closePaise: paise(b.close),
  };
}

export type ManagedPaperCheckpoint = Readonly<{
  settings: RiskSettings;
  ledger: DailyRiskState;
  position: PaperTradeState;
  identity: Trade;
}>;
export class ManagedPaper {
  private position?: PaperTradeState;
  private readonly limits;
  private identity!: Trade;
  constructor(
    readonly settings: RiskSettings,
    public ledger: DailyRiskState,
    recovery?: Readonly<{ position: PaperTradeState; identity: Trade }>,
  ) {
    const r = riskSettings.parse(settings);
    validateDailyRiskState(ledger);
    if (ledger.positions.length && !recovery)
      throw Error("Unresolved paper position. New managed entries blocked.");
    this.limits = {
      riskBps: paise(r.percent),
      dailyLossLimitPaise: paise(r.dailyLoss),
      maxTrades: r.trades,
      maxConsecutiveLosses: r.streak,
      cooldownSec: r.cooldown * 60,
      maxQuoteAgeSec: 90,
    };
    if (recovery) this.restorePosition(recovery.position, recovery.identity);
  }
  get hasOpenPosition(): boolean {
    return (this.position?.remainingLots ?? 0) > 0;
  }
  checkpoint(): ManagedPaperCheckpoint | undefined {
    if (!this.hasOpenPosition) return undefined;
    return structuredClone({
      settings: this.settings,
      ledger: this.ledger,
      position: this.position!,
      identity: this.identity,
    });
  }
  static restore(checkpoint: ManagedPaperCheckpoint): ManagedPaper {
    if (!checkpoint || !checkpoint.position || !checkpoint.identity)
      throw Error("Invalid managed position checkpoint.");
    return new ManagedPaper(
      structuredClone(checkpoint.settings),
      structuredClone(checkpoint.ledger),
      structuredClone(checkpoint),
    );
  }
  private restorePosition(p: PaperTradeState, identity: Trade) {
    const reserved = this.ledger.positions[0];
    if (
      this.ledger.positions.length !== 1 ||
      !reserved ||
      reserved.tradeId !== p.tradeId ||
      reserved.contractId !== p.contractId ||
      p.remainingLots <= 0 ||
      !Number.isSafeInteger(p.lastObservedSec) ||
      p.lastObservedSec > this.ledger.nowSec ||
      p.lastObservedSec < p.nextOpenSec ||
      identity.day !== reserved.openedDay ||
      (identity.side !== "CE" && identity.side !== "PE") ||
      !identity.expiry ||
      !Number.isFinite(identity.strike) ||
      (identity.strike ?? 0) <= 0 ||
      !Array.isArray(p.history) ||
      !Array.isArray(p.exits)
    )
      throw Error("Saved position identity or times are inconsistent.");
    const history = p.history.filter((b) => b.openSec < p.entrySec);
    let rebuilt = openPaperTrade({
      tradeId: p.tradeId,
      contractId: p.contractId,
      entrySec: p.entrySec,
      durationSec: p.durationSec,
      entryPaise: p.entryPaise,
      initialStopPaise: p.initialStopPaise,
      exitBySec: p.deadlineSec,
      history,
      config: p.config,
    });
    for (const bar of p.history.filter((b) => b.openSec >= p.entrySec)) {
      if (!rebuilt.remainingLots)
        throw Error("Checkpoint has candles after final exit.");
      rebuilt = advancePaperTrade(rebuilt, bar, candleCloseSec(bar));
    }
    const exposure = tradeExposure(rebuilt);
    if (
      !rebuilt.remainingLots ||
      (
        [
          "entryFillPaise",
          "stopPaise",
          "target1Paise",
          "target2Paise",
          "remainingLots",
          "target1Hit",
          "highWaterPaise",
          "realizedNetPaise",
          "lastMarkPaise",
          "nextOpenSec",
          "ambiguousBars",
        ] as const
      ).some((k) => rebuilt[k] !== p[k]) ||
      (
        [
          "remainingLots",
          "realizedNetPaise",
          "unrealizedNetPaise",
          "reservedRiskPaise",
          "reservedCashPaise",
        ] as const
      ).some((k) => exposure[k] !== reserved[k]) ||
      rebuilt.exits.length !== p.exits.length ||
      rebuilt.exits.some((x, i) => {
        const y = p.exits[i]!;
        return (
          (
            [
              "reason",
              "lots",
              "referencePaise",
              "fillPaise",
              "eventSec",
              "atOpen",
              "netBeforeFeesPaise",
            ] as const
          ).some((k) => x[k] !== y[k]) ||
          !Number.isSafeInteger(y.observedSec) ||
          y.observedSec < x.observedSec ||
          y.observedSec > p.lastObservedSec
        );
      })
    )
      throw Error("Saved position failed replay/accounting reconciliation.");
    this.position = {
      ...rebuilt,
      lastObservedSec: p.lastObservedSec,
      exits: structuredClone(p.exits),
    };
    this.identity = structuredClone(identity);
  }
  currentTrade(): Trade {
    if (!this.position) throw Error("No managed paper position.");
    return this.snapshot();
  }

  private record(p: PaperTradeState, now: number, state = this.ledger) {
    const revision =
      state.positions.find((x) => x.tradeId === p.tradeId)!.revision + 1;
    this.ledger = updateRiskPosition(
      state,
      p.tradeId,
      revision,
      tradeExposure(p),
      now,
      this.limits,
    );
    this.position = p;
  }
  private enter(
    o: PremiumSettings,
    c: Candidate,
    bars: Map<number, Bar>,
    at: number,
    cutoff: number,
    now: number,
  ) {
    const r = this.settings;
    const contractId = [o.index, c.expiry, c.strike, c.side].join("/");
    const tradeId = contractId + "/" + at;
    const history = [...bars.values()]
      .filter((b) => b.time < at)
      .sort((a, b) => a.time - b.time)
      .map((b) => candle(contractId, b));
    const first = candle(contractId, bars.get(at)!);
    validatePremiumCandle(first, contractId);
    const raw = first.openPaise,
      slip = paise(o.slip),
      fees = paise(o.fees);
    const atr = {
      kind: "ATR" as const,
      period: r.period,
      multiplierBps: Math.round(r.multiplier * 10000),
    };
    const method: StopMethod =
      r.stop === "ATR"
        ? atr
        : r.stop === "SWING"
          ? {
              kind: "SWING",
              leftBars: r.pivot,
              rightBars: r.pivot,
              bufferPaise: paise(r.buffer),
            }
          : r.stop === "VOLATILITY"
            ? {
                kind: "VOLATILITY",
                period: r.period,
                referenceAtrPaise: paise(r.referenceAtr),
                baseDistancePaise: paise(o.stop),
              }
            : { kind: "FIXED", distancePaise: paise(o.stop) };
    // The premium UI measures distances from the simulated buy fill. The risk API accepts the raw quote.
    const stop = initialStop({
      contractId,
      asOfSec: at,
      entryPaise: raw + slip,
      history,
      config: { method, minDistancePaise: 1, maxDistancePaise: 10000000 },
    });
    if (!stop.allowed) return stop.reason;
    if (stop.stopPaise >= raw) return "INVALID_STOP";
    const capitalPaise = paise(r.capital);
    const approval = reservePaperEntry(
      this.ledger,
      {
        nowSec: now,
        quoteSec: at,
        capitalPaise,
        cashBeforeReservationsPaise: Math.max(
          0,
          capitalPaise + this.ledger.realizedNetPaise,
        ),
        tradeId,
        contractId,
        entryPaise: raw,
        stopPaise: stop.stopPaise,
        slipPerUnitPerFillPaise: slip,
        roundTripFeesPaise: fees,
        unitsPerLot: o.lotSize,
        maxLots: o.lots,
      },
      this.limits,
    );
    if (!approval.allowed) return approval.reason;
    const trail: TrailingMethod | undefined =
      r.trail === "OFF"
        ? undefined
        : r.trail === "ATR"
          ? atr
          : r.trail === "STEP"
            ? {
                kind: "STEP",
                activationGainPaise: paise(o.t1),
                stepPaise: paise(r.distance),
                lockAtActivationPaise: slip,
              }
            : { kind: "FIXED", distancePaise: paise(r.distance) };
    const p = openPaperTrade({
      tradeId,
      contractId,
      entrySec: at,
      durationSec: 60,
      entryPaise: raw,
      initialStopPaise: stop.stopPaise,
      exitBySec: cutoff,
      history,
      config: {
        ...defaultTradeConfig(o.lotSize),
        lots: approval.lots,
        target1Lots: o.split ? Math.floor(approval.lots / 2) : 0,
        initialStopDistancePaise: stop.distancePaise,
        target1DistancePaise: paise(o.t1) + slip,
        target2DistancePaise: paise(o.t2) + slip,
        maxHoldSec: o.hold * 60,
        slipPerUnitPerFillPaise: slip,
        roundTripFeesPaise: fees,
        breakEvenAfterTarget1: r.breakEven,
        breakEvenOffsetPaise: slip,
        trailAfterTarget1: trail ? { method: trail } : undefined,
      },
    });
    this.record(p, now, approval.state);
  }
  close(now: number, price: number) {
    const p = this.position;
    if (!p || !p.remainingLots) throw Error("No open managed position.");
    return this.closeAtQuote(now, p.contractId, p.nextOpenSec, price);
  }
  closeAtQuote(
    now: number,
    contractId: string,
    quoteSec: number,
    price: number,
  ) {
    const p = this.position;
    if (!p || !p.remainingLots) throw Error("No open managed position.");
    this.record(
      closePaperTradeAtQuote(p, {
        kind: "OPTION_PREMIUM",
        contractId,
        quoteSec,
        nowSec: now,
        premiumPaise: paise(price),
        maxQuoteAgeSec: this.limits.maxQuoteAgeSec,
      }),
      now,
    );
    return this.snapshot();
  }
  advance(
    day: string,
    o: PremiumSettings,
    c: Candidate,
    bars: Map<number, Bar>,
    at: number,
    cutoff: number,
    time: number,
    liveNow: number | undefined,
    exitAt?: number,
  ): Trade | string {
    if (
      this.hasOpenPosition &&
      this.position!.contractId !==
        [o.index, c.expiry, c.strike, c.side].join("/")
    )
      throw Error("Open managed contract identity mismatch.");
    this.identity = {
      day,
      side: c.side,
      strike: c.strike,
      expiry: c.expiry,
      signalTime: c.time,
      status: "Awaiting candle",
    };
    if (time < at + 60) return this.identity;
    if (!this.position) {
      if (!bars.has(at))
        return { ...this.identity, status: "Missing premium bar" };
      const reason = this.enter(o, c, bars, at, cutoff, liveNow ?? at);
      if (reason) return reason;
    }
    let p = this.position!;
    while (p.remainingLots && p.nextOpenSec + 60 <= time) {
      const b = bars.get(p.nextOpenSec);
      if (!b)
        return {
          ...this.snapshot(),
          status: "Missing premium bar",
          openNet: undefined,
        };
      const now = liveNow ?? b.time + 60;
      if (exitAt === b.time && now - b.time <= this.limits.maxQuoteAgeSec)
        return { ...this.close(now, b.open), exitAtOpen: true };
      this.record(advancePaperTrade(p, candle(p.contractId, b), now), now);
      p = this.position!;
    }
    return this.snapshot();
  }
  private snapshot(): Trade {
    const p = this.position!,
      e = tradeExposure(p),
      last = p.exits.at(-1);
    const common = {
      ...this.identity,
      approvedLots: p.config.lots,
      entryTime: p.entrySec,
      entry: p.entryFillPaise / 100,
      stop: p.stopPaise / 100,
      t1: p.target1Paise / 100,
      t2: p.target2Paise / 100,
      firstHit: p.target1Hit,
      remainingLots: p.remainingLots,
      deadline: p.deadlineSec,
      ambiguous: p.ambiguousBars > 0,
      fees: p.config.roundTripFeesPaise / 100,
    };
    if (p.remainingLots)
      return {
        ...common,
        status: "Paper position open",
        mark: p.lastMarkPaise / 100,
        markedAt: p.nextOpenSec,
        openNet: (e.realizedNetPaise + e.unrealizedNetPaise) / 100,
      };
    return {
      ...common,
      status: {
        PROTECTIVE: "Manual exit",
        STOP: "Stop",
        TIME: "Time exit",
        TARGET_1: "T1",
        TARGET_2: "T2",
      }[last!.reason],
      exitTime: last!.eventSec,
      exit: last!.fillPaise / 100,
      exitAtOpen: last!.atOpen,
      net: e.realizedNetPaise / 100,
      gross: (e.realizedNetPaise + p.config.roundTripFeesPaise) / 100,
    };
  }
}
