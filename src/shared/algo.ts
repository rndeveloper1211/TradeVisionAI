import {
  breakout,
  dateIST,
  indexFiveMinuteBars,
  premiumSettings,
  premiumSignal,
  simulate,
  type PremiumSettings,
  type PremiumBar,
  type Side,
  type Trade,
} from "./premium";
import type { Bar } from "./indices";
import type { ManagedPaper } from "./managed-paper";

export const algoModes = [
  "Paper Algo",
  "Semi-Auto Algo",
  "Fully Automatic Algo",
] as const;
export type AlgoMode = (typeof algoModes)[number];
export type Candidate = {
  side: Side;
  strike: number;
  expiry: string;
  price: number;
  time: number;
};
export type Phase =
  | "Scanning"
  | "Confirm entry"
  | "Queued"
  | "Open"
  | "Closed"
  | "Stopped"
  | "Data unavailable";
export type AlgoView = {
  phase: Phase;
  time: number;
  note: string;
  choices: Candidate[];
  signal?: Candidate;
  trade?: Trade;
  at?: number;
  exitAt?: number;
};

type Chain = { expiry: string; bars: Map<number, Bar> };
const key = (side: Side, strike: number) => side + "/" + strike;
const round = (v: number) => Math.round(v * 100) / 100;

// One contract and one paper position per run. Never use a later bar to make an entry decision.
export class AlgoSession {
  private spot = new Map<number, Bar>();
  private chain = new Map<string, Chain>();
  private open: number;
  readonly cutoff: number;
  private lastSignal = 0;
  private contract?: Candidate;
  private at = 0;
  private exitAt?: number;
  private expiry?: string;
  view: AlgoView;
  constructor(
    readonly mode: AlgoMode,
    readonly options: PremiumSettings,
    readonly day: string,
    readonly live = false,
    readonly risk?: ManagedPaper,
  ) {
    premiumSettings.parse(options);
    if (risk && options.goalMode)
      throw Error("Managed risk requires point targets. Turn off goal mode.");
    this.open = Date.parse(day + "T09:15:00+05:30") / 1000;
    this.cutoff =
      this.open + (options.opening || options.goalMode ? 900 : 22500);
    this.view = {
      phase: "Scanning",
      note: "Waiting for a completed candle",
      time: this.open,
      choices: [],
    };
  }
  indexChart() {
    return indexFiveMinuteBars(this.spot, this.open, this.view.time);
  }
  previewContracts() {
    if (this.view.phase !== "Scanning") return [];
    return [...this.chain]
      .filter(([, chain]) => chain.bars.has(this.view.time - 60))
      .map(([id]) => id);
  }
  chartBars(preview?: string) {
    const signal = this.view.signal;
    const id = signal ? key(signal.side, signal.strike) : preview;
    if (!id) return [];
    const bars = this.chain.get(id)?.bars;
    return [...(bars?.values() ?? [])]
      .filter((b) => b.time + 60 <= this.view.time)
      .sort((a, b) => a.time - b.time)
      .slice(-90);
  }
  ingest(rows: PremiumBar[], replacePair = false) {
    if (replacePair && !this.contract && this.view.phase === "Scanning")
      this.chain.clear();
    for (const b of rows) {
      if (
        dateIST(b.time) !== this.day ||
        b.time < this.open ||
        b.time >= this.cutoff
      )
        continue;
      if (b.side === "INDEX") {
        this.spot.set(b.time, b);
        continue;
      }
      if (this.expiry && this.expiry !== b.expiry)
        throw Error("Use only one expiry per session.");
      this.expiry = b.expiry;
      const id = key(b.side, b.strike);
      if (!this.chain.has(id))
        this.chain.set(id, { expiry: b.expiry, bars: new Map() });
      const bars = this.chain.get(id)!.bars;
      // Preserve candles already consumed by the locked position. A late
      // missing candle may still be supplied, but a fill cannot be rewritten.
      if (
        this.contract &&
        id === key(this.contract.side, this.contract.strike) &&
        b.time + 60 <= this.view.time &&
        bars.has(b.time)
      )
        continue;
      bars.set(b.time, { ...b });
    }
  }
  private candidate(
    side: Side,
    strike: number,
    t: number,
  ): Candidate | undefined {
    const chain = this.chain.get(key(side, strike));
    const bar = chain?.bars.get(t);
    if (chain && bar)
      return {
        side,
        strike,
        time: t + 60,
        price: bar.close,
        expiry: chain.expiry,
      };
  }
  private schedule(c: Candidate, now: number) {
    if (now < c.time || now - c.time >= 60 || this.lastSignal > c.time)
      throw Error("Signal expired. Wait for the next close.");
    const at = this.live ? Math.ceil(now / 60) * 60 : c.time;
    if (at >= this.cutoff) throw Error("No entry window left.");
    this.contract = c;
    this.at = at;
    this.view = {
      phase: "Queued",
      time: c.time,
      signal: c,
      choices: [],
      at,
      note: "Virtual entry at the next eligible open. Waiting for that candle to close.",
    };
  }
  buy(c: Candidate, now: number) {
    if (
      this.mode !== algoModes[0] ||
      this.view.phase !== "Scanning" ||
      !this.view.choices.includes(c)
    )
      throw Error("Select a current contract.");
    this.schedule(c, now);
  }
  decide(confirm: boolean, now: number) {
    const c = this.view.signal;
    if (this.mode !== algoModes[1] || this.view.phase !== "Confirm entry" || !c)
      throw Error("No pending signal.");
    if (confirm) this.schedule(c, now);
    else
      this.view = {
        phase: "Scanning",
        choices: [],
        time: c.time,
        note: "Signal skipped",
      };
  }
  stop() {
    if (
      this.contract &&
      this.view.trade?.entry !== undefined &&
      this.view.phase === "Open"
    )
      throw Error("Exit the virtual position before stopping.");
    this.abandon();
  }
  abandon() {
    if (this.view.phase === "Closed") return;
    this.contract = undefined;
    this.view = {
      phase: "Stopped",
      time: this.view.time,
      note:
        this.view.phase === "Open"
          ? "Incomplete session · No exit or P&L recorded"
          : "Session stopped",
      choices: [],
    };
  }
  exit(now: number) {
    const trade = this.view.trade;
    if (
      this.view.phase !== "Open" ||
      trade?.openNet === undefined ||
      trade.mark === undefined ||
      !trade.markedAt ||
      !Number.isFinite(now) ||
      now < trade.markedAt ||
      now - trade.markedAt >= 60
    )
      throw Error("A fresh completed premium candle is required to exit.");
    if (this.live) {
      if (this.exitAt !== undefined) throw Error("Exit already requested.");
      // The live clock is truncated to seconds. The current minute's open
      // may already have passed even when the displayed second is zero.
      this.exitAt = (Math.floor(now / 60) + 1) * 60;
      this.view = {
        ...this.view,
        exitAt: this.exitAt,
        note: "Exit requested. Stops, targets and timed exits remain active.",
      };
      return;
    }
    if (this.risk) {
      this.view = {
        ...this.view,
        phase: "Closed",
        note: "Manual virtual exit",
        trade: this.risk.close(now, trade.mark),
      };
      return;
    }
    this.view = {
      ...this.view,
      phase: "Closed",
      note: "Manual virtual exit",
      trade: {
        ...trade,
        status: "Manual exit",
        exit: round(Math.max(0, trade.mark - this.options.slip)),
        exitTime: trade.markedAt,
        gross: round(trade.openNet + this.options.fees),
        net: trade.openNet,
        openNet: undefined,
        remainingLots: 0,
      },
    };
  }
  advance(time: number, now = time) {
    if (
      this.view.phase === "Closed" ||
      this.view.phase === "Stopped" ||
      time < this.view.time ||
      time > now
    )
      return;
    time = Math.min(time, this.cutoff);
    if (this.contract) {
      const c = this.contract;
      const chain = this.chain.get(key(c.side, c.strike))!;
      const expiredExit =
        this.risk && this.exitAt !== undefined && now - this.exitAt > 90;
      if (expiredExit) this.exitAt = undefined;
      const trade = this.risk
        ? this.risk.advance(
            this.day,
            this.options,
            c,
            chain.bars,
            this.at,
            this.cutoff,
            time,
            this.live ? now : undefined,
            this.exitAt,
          )
        : simulate(
            {
              day: this.day,
              side: c.side,
              strike: c.strike,
              expiry: c.expiry,
              status: "Confirmed",
            },
            chain.bars,
            this.at,
            this.cutoff,
            this.options,
            time,
            this.exitAt,
          );
      if (typeof trade === "string") {
        this.view = {
          phase: "Stopped",
          time,
          note: "Entry blocked · " + trade,
          choices: [],
        };
        return;
      }
      const phase: Phase =
        trade.net !== undefined
          ? "Closed"
          : trade.status === "Paper position open"
            ? "Open"
            : trade.status === "Awaiting candle"
              ? "Queued"
              : "Data unavailable";
      this.view = {
        phase,
        trade,
        signal: c,
        time,
        choices: [],
        at: this.at,
        exitAt: phase === "Open" ? this.exitAt : undefined,
        note:
          expiredExit && phase === "Open"
            ? "Stale exit quote. Request a fresh exit."
            : phase === "Open" && this.exitAt
              ? "Exit requested. Waiting for the next eligible candle to close."
              : trade.status,
      };
      return;
    }
    if (time >= this.cutoff || now >= this.cutoff) {
      this.view = {
        phase: "Stopped",
        time,
        note: "Session ended",
        choices: [],
      };
      return;
    }
    if (
      this.view.phase === "Confirm entry" &&
      time === this.view.time &&
      now - time < 60
    )
      return;
    const t = time - 60;
    this.view = {
      phase: "Scanning",
      time,
      note: "Waiting for confirmation",
      choices: [],
    };
    if (now - time >= 60 || time <= this.open) {
      this.view.note = "Waiting for a fresh candle";
      return;
    }
    if (this.mode === algoModes[0]) {
      for (const id of this.chain.keys()) {
        const [side, strike] = id.split("/");
        const c = this.candidate(side as Side, Number(strike), t);
        if (c) this.view.choices.push(c);
      }
      this.view.note = this.view.choices.length
        ? "Choose a contract for virtual entry"
        : "No current premium";
      return;
    }
    if (time <= this.open + 300 || time <= this.lastSignal) return;
    const dir = premiumSignal(this.spot, this.open, t, this.options);
    if (!dir) {
      this.view.note =
        dir === undefined
          ? "Index candles unavailable"
          : this.options.strategy === "Big Bar EMA 9/15"
            ? "Waiting for Big Bar and fresh EMA crossover"
            : "Flat index candle";
      return;
    }
    const c = this.candidate(dir.side, dir.strike, t);
    const series = this.chain.get(key(dir.side, dir.strike))?.bars;
    const prev = series?.get(t - 60),
      bar = series?.get(t);
    if (!c || !prev || !bar) {
      this.view.note =
        "Waiting for " + dir.strike + " " + dir.side + " candles";
      return;
    }
    if (!breakout(prev, bar)) return;
    if (this.live && Math.ceil(now / 60) * 60 >= this.cutoff) {
      this.view.note = "No entry window left";
      return;
    }
    this.lastSignal = time;
    if (this.mode === algoModes[1])
      this.view = {
        ...this.view,
        phase: "Confirm entry",
        signal: c,
        note: "Confirm or skip before the next minute",
      };
    else this.schedule(c, now);
  }
}
