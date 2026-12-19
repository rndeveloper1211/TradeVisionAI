import { HistoricalOptionService } from "./historical-options";
import type {
  BacktestReport,
  TradeLayer,
} from "../../shared/research/toolbar-backtest";
import type { BacktestRisk } from "../../shared/research/backtest-risk";
import { identifyIndex } from "../browser/angel-series";
import {
  dateIST,
  type PremiumBar,
  type premiumFeed,
} from "../../shared/premium";
import { OptionService } from "./chain";
import {
  selectPair,
  metrics, pickStrike,
  type autoRequest,
  type chainRequest,
} from "../../shared/chain";
import { prefix } from "../../shared/indices";
import { aggregate, analyze, inSession, parseHistory } from "./analysis";
import { HistoryFeed, Stream, mapping } from "./feed";
import { session } from "../browser/indstocks";
import {
  indices,
  rules,
  selected,
  instruments,
  executions,
  type Index,
  type IndexCommand,
  type Config,
  type Bar,
  type Row,
  type Signal,
  type Snapshot,
} from "../../shared/indices";
import {
  chooseDailyTrade,
  confirms,
  continuousSession,
  evidence,
  type Candidate,
  tradingDay,
  type DailyTrade,
} from "../../shared/daily-trade";

const empty = (index: Index): Row => ({ index, status: "Idle", signals: [] });
const key = (s: Signal) =>
  [s.index, s.strategy, s.minutes, s.time, s.direction].join("/");
const seconds = () => Math.floor(Date.now() / 1000);
const hasSessionGap = (bars: Bar[] | undefined, open: number) =>
  !!bars
    ?.filter((b) => b.time >= open)
    .some((b, j) => b.time !== open + j * 60);
export class IndexScanner {
  private run: "Idle" | "Scanning" | "Paused" = "Idle";
  private token = "";
  private rows = new Map<Index, Row>();
  private bars = new Map<Index, Bar[]>();
  private imports = new Map<Index, Bar[]>();
  private history: Signal[] = [];
  private dailyIssue?: string;
  private recorded = new Set<string>();
  private last = new Map<Index, number>();
  private checked = new Map<Index, number>();
  private failure = new Map<Index, string>();
  private busy = false;
  private pendingCommand = false;
  private researchWatch = new Map<Index, number>();
  private subscriptions(now: number) {
    for (const [i, until] of this.researchWatch)
      if (now >= until) this.researchWatch.delete(i);
    return [
      ...new Set([
        ...instruments(this.config, this.run === "Scanning"),
        ...this.researchWatch.keys(),
      ]),
    ];
  }
  private revision = 0;
  private manual = false;
  private refresh = false;
  private phase = "";
  private dailyTrade?: DailyTrade;
  private dailyTradeDay?: number;
  private retry = 0;
  constructor(
    public config: Config,
    private notify: (s: DailyTrade) => void,
    private save: (c: Config) => Promise<void>,
    private feed = new HistoryFeed(),
    private socket = new Stream(),
    private lock?: {
      load: (day: number) => DailyTrade | undefined;
      save: (day: number, trade: DailyTrade) => void;
    },
  ) {
    this.resetDay(seconds());
  }
  private resetDay(now: number) {
    const day = tradingDay(now);
    if (this.dailyTradeDay === day) return;
    this.dailyTradeDay = day;
    this.dailyIssue = undefined;
    this.dailyTrade = undefined;
    try {
      const trade = this.lock?.load(day);
      if (trade && tradingDay(trade.time) !== day)
        throw Error("Daily lock has the wrong session");
      this.dailyTrade = trade;
    } catch {
      this.dailyIssue = "Cannot verify today's paper lock. Selection paused.";
    }
  }
  live(index: Index) {
    const bar = this.socket.developing.get(index);
    const fresh = (this.socket.ticks.get(index)?.time ?? 0) >= seconds() - 30;
    const socket = !mapping(this.config, index, "stream")
      ? "Disconnected · missing or duplicate stream ID"
      : this.socket.status === "Connected" && !fresh
        ? "Waiting for tick"
        : this.socket.status;
    return {
      socket,
      developing:
        socket === "Connected" &&
        fresh &&
        bar &&
        bar.time === Math.floor(seconds() / 60) * 60
          ? bar
          : undefined,
    };
  }
  // The running index scanner owns automatic selection; chart/research scans
  // can still display their candidates, but cannot race its multi-index batch.
  canSelectPaper(source: "index" | "research", now = seconds()) {
    this.resetDay(now);
    return (
      !this.dailyTrade &&
      !this.dailyIssue &&
      (source === "index" || this.run !== "Scanning")
    );
  }
  async enrich(batch: Candidate[], source: "index" | "research" = "index") {
    const service = this.options,
      token = this.token,
      generation = this.revision;
    const now = seconds();
    if (!token || !this.canSelectPaper(source, now)) return;
    const fresh = batch.filter(
      (c) =>
        !c.volume &&
        c.time <= now &&
        now - c.time < Math.min(90, c.minutes * 60),
    );
    await Promise.all(
      [...new Set(fresh.map((c) => c.index))].map(async (index) => {
        try {
          const chain = await service.chain(token, index, undefined, seconds());
          if (service === this.options && generation === this.revision)
            for (const c of fresh)
              if (c.index === index) c.option = confirms(chain, c, seconds());
        } catch {
          for (const c of fresh) if (c.index === index) c.option = false;
        }
      }),
    );
  }
  selectPaper(
    batch: Candidate[],
    now = seconds(),
    source: "index" | "research" = "index",
  ) {
    if (!this.canSelectPaper(source, now)) return;
    const day = tradingDay(now);
    // Re-read the shared lock immediately before attempting an exclusive write.
    // Another scanner instance may have selected since our initial load.
    try {
      const trade = this.lock?.load(day);
      if (trade && tradingDay(trade.time) !== day)
        throw Error("Daily lock has the wrong session");
      if (trade) {
        this.dailyTrade = trade;
        return;
      }
    } catch {
      this.dailyIssue = "Cannot verify today's paper lock. Selection paused.";
      return;
    }
    const c = this.config;
    const best = chooseDailyTrade(
      undefined,
      batch.filter((candidate) => {
        const o = c.byIndex[candidate.index];
        return (
          !!o &&
          o.enabled &&
          (c.allAlerts || c.alertList.includes(candidate.index)) &&
          (!o.alerts ||
            !rules.some((r) => r === candidate.strategy) ||
            o.alertRules.some((r) => r === candidate.strategy))
        );
      }),
      now,
    );
    if (!best) return;
    try {
      this.lock?.save(day, best);
    } catch {
      // Exclusive creation can lose a race; adopt the persisted winner without
      // sending another alert. Fail closed if the lock cannot be read.
      try {
        const winner = this.lock?.load(day);
        if (winner && tradingDay(winner.time) === day) {
          this.dailyTrade = winner;
          return;
        }
      } catch {
        // No trustworthy lock available.
      }
      this.dailyIssue = "Cannot save paper lock. Alert withheld.";
      return;
    }
    this.dailyTrade = best;
    const o = c.byIndex[best.index];
    if (
      o.alerts &&
      (c.allAlerts || c.alertList.includes(best.index)) &&
      (!rules.some((r) => r === best.strategy) ||
        o.alertRules.some((r) => r === best.strategy))
    ) {
      try {
        this.notify(best);
      } catch {
        this.dailyIssue = "Daily paper pick locked; notification failed.";
      }
    }
    return best;
  }
  get generation() {
    return this.revision;
  }
  private options = new OptionService();
  private health = this.emptyHealth();
  private emptyHealth(): import("../../shared/schemas/ipc").PremiumDiagnostics {
    return {
      connected: false,
      verified: false,
      testing: false,
      progress: "",
      checks: {},
    };
  }
  async diagnostics(test: boolean) {
    const health = this.health,
      token = this.token;
    const valid = () => health === this.health;
    if (test && token && !health.testing) {
      health.testing = true;
      health.checks = {};
      try {
        await new HistoricalOptionService(
          fetch,
          (message) => (health.progress = message),
          () => (health.verified = false),
        ).diagnose(token, valid, health, seconds(), () =>
          this.options.indexHistoryId(token, "NIFTY 50", seconds()),
        );
      } finally {
        health.testing = false;
        health.progress = "";
      }
    }
    return this.health;
  }
  async verifyPremiumSession() {
    const health = this.health;
    if (!health.verified || health.testing || !this.token)
      throw Error("Connect INDmoney and test the historical API first.");
    try {
      await new HistoricalOptionService().profile(
        this.token,
        () => health === this.health,
        health,
      );
      if (this.health !== health) throw Error("Session changed. Test again.");
    } catch (e) {
      health.checks.profile =
        e instanceof Error ? e.message : "Profile verification failed.";
      throw e;
    }
  }
  async historicalPremiumBacktest(
    spot: BacktestReport,
    risk: BacktestRisk,
    layers: TradeLayer[],
    now = seconds(),
  ) {
    const token = this.token,
      generation = this.revision;
    const health = this.health;
    if (!health.verified) throw Error("Verify INDmoney before replay.");
    return new HistoricalOptionService(
      fetch,
      (message) => (health.progress = message),
      () => (health.verified = false),
    )
      .run(
        token,
        identifyIndex(spot.instrument),
        spot,
        risk,
        layers,
        now,
        () => generation === this.revision && token === this.token,
      )
      .finally(() => {
        health.progress = "";
      });
  }
  async instrumentList(now = seconds()) {
    const token = this.token,
      service = this.options;
    if (!token) throw Error("Connect INDstocks in Index Scanner first.");
    const rows = await service.indexHistoryIds(token, now);
    if (service !== this.options)
      throw Error("Connection changed. Reload instrument IDs.");
    return rows;
  }
  async researchHistory(
    wanted: Index[],
    now: number,
    range?: { from: number; to: number },
    useMaster = false,
  ) {
    const token = this.token,
      service = this.options,
      feed = this.feed,
      config = this.config,
      generation = this.revision;
    if (!token) throw Error("Connect INDstocks in Index Scanner first.");
    const codes = new Map<Index, string>();
    for (const index of wanted) {
      const code = mapping(config, index, "rest");
      if (!code && !useMaster) continue;
      let id: string;
      try {
        id = await service.indexHistoryId(token, index, now);
      } catch (error) {
        if ((error as Error).message.startsWith("No unique INDstocks index"))
          continue;
        throw error;
      }
      if (generation !== this.revision)
        throw Error("Connection or settings changed.");
      const resolved=prefix(index) + "_" + id;
      if(useMaster || code===resolved)codes.set(index,resolved);
    }
    if (generation !== this.revision)
      throw Error("Connection or settings changed.");
    if (
      range &&
      (!codes.size ||
        range.to > now - 2 ||
        range.from >= range.to ||
        range.to - range.from > 7 * 86400)
    )
      throw Error(
        !codes.size ? "Index history ID mismatch" : "Invalid history range",
      );
    if (!range)
      for (const i of codes.keys())
        this.researchWatch.set(
          i,
          now + Math.max(90, this.config.byIndex[i].primary * 60 + 15),
        );
    const series = await feed.read(
      token,
      [...codes.values()],
      range ? range.to + 2 : now,
      range?.from,
      !!range,
    );
    if (generation !== this.revision)
      throw Error("Connection or settings changed.");
    return new Map(
      wanted.map((i) => [i, series.get(codes.get(i) ?? "") ?? []]),
    );
  }
  get flashSession(){
    return this.token ? this.revision : undefined;
  }
  async flashOptions(index:Index,now:number){
    const service=this.options;
    this.researchWatch.set(index,now+90);
    const chain=await service.chain(this.token,index,undefined,now);
    if(service!==this.options)throw Error("INDstocks connection changed.");
    const atm=pickStrike(chain.rows,chain.spot,"CE",false);
    if(!atm)return;
    const summary=metrics(chain.rows);
    return {spot:chain.spot,expiry:chain.expiry,received:chain.received,strike:atm.strike,
      pcr:summary.pcr,call:atm.CE,put:atm.PE,callPeak:summary.CE.peak,putPeak:summary.PE.peak};
  }
  async optionChain(q: typeof chainRequest._output, now = seconds()) {
    const service = this.options;
    const result = await service.view(this.token, q, now, this.feed);
    if (this.options !== service) throw Error("Session changed");
    return result;
  }
  async autoPremium(q: typeof autoRequest._output, now = seconds()) {
    const token = this.token,
      service = this.options,
      generation = this.revision,
      feed = this.feed;
    const code = mapping(this.config, q.index, "rest");
    if (!token || !code)
      throw Error("Connect and set the index history ID in Index Scanner.");
    const { open, end, weekend } = session(now);
    if (weekend || now < open + 62 || (q.expiry && q.expiry < dateIST(now)))
      throw Error("No current session or contract expired.");
    if (
      code !==
      prefix(q.index) +
        "_" +
        (await service.indexHistoryId(token, q.index, now))
    )
      throw Error("History ID mismatch");
    if (generation !== this.revision) throw Error("Session changed");
    const [chain, snap] = await Promise.all([
      service.chain(token, q.index, q.expiry, now),
      feed.read(token, [code], Math.min(end + 2, now), open),
    ]);
    if (generation !== this.revision) throw Error("Session changed");
    const bars = snap.get(code) ?? [];
    // Match premiumSignal's last completed five-minute index candle at the option bar's open.
    const t = Math.floor((now - 2) / 60) * 60 - 60;
    const boundary = open + Math.floor((t - open) / 300) * 300;
    const reference =
      boundary <= open
        ? chain.spot
        : bars.find((b) => b.time === boundary - 60)?.close;
    if (!reference) throw Error("Waiting for the five-minute index close.");
    const autoPair = selectPair(chain, reference, q.step, q.itm);
    const premium = await this.premium(autoPair, now, bars);
    return { autoPair, premium };
  }
  async premium(
    q: typeof premiumFeed._output,
    now = seconds(),
    knownSpot?: Bar[],
  ): Promise<PremiumBar[]> {
    const token = this.token,
      generation = this.revision,
      service = this.options,
      feed = this.feed;
    const code = mapping(this.config, q.index, "rest");
    if (!token || !code)
      throw Error(
        "Connect in Index Scanner and configure the index history ID.",
      );
    const { open, end, weekend } = session(now);
    if (weekend || now < open + 62 || q.expiry < dateIST(now))
      throw Error("No current session or contract expired.");
    if (q.CE.id === q.PE.id)
      throw Error("Use different CE and PE instrument IDs.");
    if (![q.CE.id, q.PE.id].every((id) => /^[1-9]\d{0,11}$/.test(id)))
      throw Error("Invalid option instrument ID.");
    if (
      code !==
      prefix(q.index) +
        "_" +
        (await service.indexHistoryId(token, q.index, now))
    )
      throw Error("History ID mismatch");
    if (generation !== this.revision) throw Error("Session changed");
    if (!knownSpot) {
      const chain = await service.chain(token, q.index, q.expiry, now);
      if (generation !== this.revision) throw Error("Session changed");
      for (const side of ["CE", "PE"] as const)
        if (
          chain.rows.find((row) => row.strike === q[side].strike)?.[side]
            ?.id !== q[side].id
        )
          throw Error(
            "Option ID does not match the selected strike, expiry and side.",
          );
    }
    const segment = prefix(q.index) === "NIDX" ? "NFO_" : "BFO_";
    const ids = [code, segment + q.CE.id, segment + q.PE.id];
    const result = await feed.read(
      token,
      knownSpot ? ids.slice(1) : ids,
      Math.min(end + 2, now),
      open,
    );
    if (generation !== this.revision) throw Error("Session changed");
    if (knownSpot) result.set(code, knownSpot);
    if (ids.some((id) => !result.get(id)?.length))
      throw Error(
        "Missing index, CE or PE bars. Verify instrument IDs and API access.",
      );
    const rows: PremiumBar[] = result
      .get(code)!
      .map((b) => ({ ...b, side: "INDEX" }));
    for (const side of ["CE", "PE"] as const)
      for (const b of result.get(segment + q[side].id)!)
        rows.push({ ...b, side, strike: q[side].strike, expiry: q.expiry });
    return rows.filter((b) => b.time >= open && b.time < end);
  }
  dispose() {
    this.options = new OptionService();
    this.token = "";
    this.health = this.emptyHealth();
    this.socket.close();
    this.researchWatch.clear();
    this.revision++;
  }
  async command(cmd: IndexCommand): Promise<Snapshot> {
    if (cmd.type === "indexSettings") {
      const old = this.config;
      this.config = cmd.config;
      for (const i of indices) {
        const a = old.byIndex[i],
          b = this.config.byIndex[i];
        if (JSON.stringify(a) !== JSON.stringify(b)) {
          this.rows.delete(i);
          this.last.delete(i);
          if (a.rest !== b.rest || a.stream !== b.stream) {
            this.bars.delete(i);
            this.checked.delete(i);
            this.socket.ticks.delete(i);
            this.socket.developing.delete(i);
            this.failure.delete(i);
          }
        }
      }
      if (JSON.stringify(old) !== JSON.stringify(this.config)) {
        this.revision++;
        this.manual = false;
        this.last.clear();
      }
      for (const i of indices) {
        if (!selected(this.config).includes(i)) {
          this.rows.delete(i);
          this.last.delete(i);
        }
        if (!mapping(this.config, i, "rest")) this.bars.delete(i);
        if (!mapping(this.config, i, "stream")) {
          this.socket.ticks.delete(i);
          this.socket.developing.delete(i);
        }
      }
      await this.save(this.config);
    } else if (cmd.type === "indexConnect") {
      this.dispose();
      this.token = cmd.token;
      this.health.connected = true;
      this.feed = new HistoryFeed();
      this.bars.clear();
      this.rows.clear();
      this.failure.clear();
      this.checked.clear();
      this.last.clear();
      this.retry = 0;
      if (this.config.autoStart) this.run = "Scanning";
    } else if (cmd.type === "indexImport") {
      this.imports.set(cmd.index, parseHistory(cmd.csv, seconds()));
      this.rows.delete(cmd.index);
      this.last.delete(cmd.index);
      this.revision++;
    } else {
      switch (cmd.action) {
        case "resolveHistory": {
          if (!this.token) throw Error("Connect INDstocks first.");
          const service = this.options,
            previous = this.config;
          const config = structuredClone(previous);
          for (const i of indices) {
            if (config.byIndex[i].rest) continue;
            try {
              config.byIndex[i].rest = await service.indexHistoryId(
                this.token,
                i,
                seconds(),
              );
            } catch (e) {
              if (!(e as Error).message.startsWith("No unique INDstocks index"))
                throw e;
            }
            if (service !== this.options || this.config !== previous)
              throw Error("Connection or settings changed. Retry ID lookup.");
          }
          return this.command({ type: "indexSettings", config });
        }
        case "snapshot":
          return this.snapshot();
        case "start":
        case "resume":
          this.run = "Scanning";
          this.last.clear();
          break;
        case "pause":
        case "stop":
          this.run = cmd.action === "pause" ? "Paused" : "Idle";
          this.phase = "";
          this.manual = false;
          this.revision++;
          break;
        case "disconnect":
          this.dispose();
          this.run = "Idle";
          this.manual = false;
          this.bars.clear();
          this.rows.clear();
          this.failure.clear();
          this.checked.clear();
          break;
        case "clear":
          this.history = [];
          break;
        case "analyze":
          this.manual = true;
          break;
        case "refresh":
          this.refresh = true;
          break;
        case "removeImport":
          this.imports.delete(this.config.chart);
          this.rows.delete(this.config.chart);
          this.last.delete(this.config.chart);
          this.revision++;
          break;
      }
    }
    if (this.busy) this.pendingCommand = true;
    void this.tick().catch(() => {
      this.phase = "Disconnected";
    });
    return this.snapshot();
  }
  async tick(now = seconds()) {
    // A pending historical request must never stall active quote subscriptions.
    if (this.busy) {
      const { weekend, open, end } = session(now);
      this.socket.sync(
        this.token,
        this.config,
        !weekend && now >= open && now < end ? this.subscriptions(now) : [],
        now,
      );
      return;
    }
    this.busy = true;
    const rev = this.revision;
    const c = this.config;
    const { open, end, weekend } = session(now);
    this.resetDay(now);
    const market = !weekend && now >= open && now < end;
    const manual = this.manual,
      refresh = this.refresh;
    this.manual = this.refresh = false;
    const running = this.run === "Scanning";
    const group = selected(c);
    const active = manual
      ? group
      : running && market
        ? group.filter(
            (i) =>
              c.execution !== executions[2] || inSession(now, c.byIndex[i]),
          )
        : [];
    const wanted = this.subscriptions(now);
    try {
      this.socket.sync(this.token, c, market ? wanted : [], now);
      if (running && !manual)
        for (const i of group)
          if (!active.includes(i) && !this.rows.get(i)?.historical)
            this.rows.set(i, {
              ...empty(i),
              status: "Market Closed",
              note: market
                ? "Outside scheduled session"
                : "Regular session closed",
            });
      const need = [
        ...new Set([c.chart, ...c.watch, ...active, ...(refresh ? group : [])]),
      ].filter((i) => {
        if (
          !this.token ||
          !mapping(c, i, "rest") ||
          (manual && this.imports.has(i))
        )
          return false;
        const checked = this.checked.get(i) ?? 0;
        if (now < this.retry || now - checked < 5) return false;
        if (refresh || manual || !checked) return true;
        if (!market) return checked < end && now >= end && now <= end + 60;
        const latest = this.bars.get(i)?.at(-1)?.time ?? 0;
        return (
          now - checked >= 12 &&
          (latest + 60 < Math.floor((now - 2) / 60) * 60 ||
            this.failure.has(i) ||
            hasSessionGap(this.bars.get(i), open))
        );
      });
      if (need.length) {
        this.phase = "Connecting";
        for (const i of need) this.checked.set(i, now);
        try {
          // Fetch only the tail after initial load. Re-read recent bars for late corrections.
          const oldest = Math.min(
            ...need.map((i) => this.bars.get(i)?.at(-1)?.time ?? 0),
          );
          const from =
            oldest >= open && !manual && !refresh
              ? need.some((i) => hasSessionGap(this.bars.get(i), open))
                ? open
                : Math.max(open, oldest - 300)
              : undefined;
          const verified: Index[] = [];
          for (const i of need) {
            try {
              const id = await this.options.indexHistoryId(this.token, i, now);
              if (rev !== this.revision) return;
              if (id !== c.byIndex[i].rest)
                throw Error("History ID mismatch. Expected " + id);
              verified.push(i);
            } catch (e) {
              if (rev !== this.revision) return;
              const message =
                e instanceof Error ? e.message : "Index master unavailable";
              if (
                !message.startsWith("No unique INDstocks index") &&
                !message.startsWith("History ID mismatch")
              )
                throw e;
              this.bars.delete(i);
              this.failure.set(i, message);
            }
          }
          const data = await this.feed.read(
            this.token,
            verified.map((i) => mapping(c, i, "rest")!),
            now,
            from,
          );
          if (rev !== this.revision) {
            for (const i of need) this.checked.delete(i);
            return;
          }
          for (const i of verified) {
            const bars = data.get(mapping(c, i, "rest")!);
            if (bars?.length) {
              const previous = this.bars.get(i);
              const merged =
                from && previous
                  ? [
                      ...previous.filter((b) => b.time < from),
                      ...bars.filter((b) => b.time >= from),
                    ].slice(-2600)
                  : bars;
              const previousLast = previous?.at(-1)?.time;
              if (
                previousLast !== undefined &&
                JSON.stringify(
                  previous?.filter((b) => b.time >= (from ?? 0)),
                ) !==
                  JSON.stringify(
                    merged.filter(
                      (b) => b.time >= (from ?? 0) && b.time <= previousLast,
                    ),
                  )
              )
                this.last.delete(i);
              this.bars.set(i, merged);
              this.failure.delete(i);
            } else {
              this.bars.delete(i);
              this.failure.set(i, "No provider data for this instrument");
            }
          }
        } catch (e) {
          if (rev !== this.revision) return;
          const message = e instanceof Error ? e.message : "Disconnected";
          this.retry = now + (/^(401|403|429)\b/.test(message) ? 60 : 15);
          for (const i of need) this.failure.set(i, message);
        }
      }
      if (!active.length) return;
      this.phase = "Analyzing";
      let switchTo: Index | undefined;
      const dailyCandidates: Candidate[] = [];
      for (const i of active) {
        await new Promise<void>((resolve) => setImmediate(resolve));
        if (rev !== this.revision) return;
        const opt = c.byIndex[i];
        const imported = manual ? this.imports.get(i) : undefined;
        const source = imported ?? this.bars.get(i);
        const latest = source?.at(-1);
        const historical =
          !!imported || !market || (!!latest && now - latest.time - 60 > 90);
        const error = imported
          ? undefined
          : !this.token
            ? "Connect INDstocks or import historical data"
            : !mapping(c, i, "rest")
              ? "Missing or duplicate history ID"
              : this.failure.get(i);
        if (
          error ||
          !source ||
          !latest ||
          (!manual && (historical || latest.time < open))
        ) {
          this.rows.set(i, {
            ...empty(i),
            status:
              !this.token && !imported ? "Disconnected" : "Data Unavailable",
            note: error ?? "Waiting for current candles",
          });
          this.last.delete(i);
          continue;
        }
        if (!historical && !continuousSession(source, now - 2)) {
          this.rows.set(i, {
            ...empty(i),
            status: "Data Unavailable",
            note: "Stale or incomplete 1m session",
          });
          this.last.delete(i);
          continue;
        }
        const close = aggregate(source.slice(-800), opt.primary).at(-1);
        if (!close) {
          this.rows.set(i, {
            ...empty(i),
            status: "Data Unavailable",
            note: "No complete primary bars",
          });
          this.last.delete(i);
          continue;
        }
        const closeTime = Math.min(
          close.time + opt.primary * 60,
          session(close.time).end,
        );
        if (
          !manual &&
          (close.time < open || now - closeTime >= opt.primary * 60 + 2)
        ) {
          this.rows.set(i, {
            ...empty(i),
            status: "Data Unavailable",
            note: "Waiting for a current primary close",
          });
          this.last.delete(i);
          continue;
        }
        const mark =
          c.execution === executions[0] ? Math.floor(now / 3) : close.time;
        if (!manual && !refresh && this.last.get(i) === mark) continue;
        if (!manual) this.last.set(i, mark);
        else this.last.delete(i);
        const result = analyze(i, source.slice(-1200), opt, historical);
        this.rows.set(i, {
          ...result,
          index: i,
          historical,
          imported: !!imported,
          analyzed: now,
          asOf: latest.time + 60,
        });
        for (const signal of result.signals) {
          const id = key(signal);
          const record = id + "/" + historical;
          if (!this.recorded.has(record)) {
            this.recorded.add(record);
            this.history = [signal, ...this.history].slice(0, 200);
          }
          if (
            !historical &&
            !manual &&
            !this.dailyTrade &&
            now - signal.time < Math.min(90, opt.primary * 60) &&
            (c.allAlerts || c.alertList.includes(i)) &&
            (!opt.alerts || opt.alertRules.includes(signal.strategy))
          ) {
            const bars = aggregate(source, opt.primary);
            dailyCandidates.push({
              ...signal,
              source: "INDmoney",
              version: "1.0",
              validation: "Verified",
              ...evidence(
                bars,
                opt.primary,
                opt.higher,
                signal.direction === "Long" ? 1 : -1,
                Math.abs(signal.entry - signal.stop),
              ),
            });
          }
        }
      }
      if (dailyCandidates.length && this.canSelectPaper("index")) {
        await this.enrich(dailyCandidates);
        if (rev !== this.revision) return;
        const current = seconds();
        const best = this.selectPaper(
          dailyCandidates.filter((candidate) => {
            const bars = this.bars.get(candidate.index);
            return !!bars && continuousSession(bars, current - 2);
          }),
          current,
        );
        if (best && c.switchChart && !c.follow) switchTo = best.index;
      }
      if (switchTo && this.config.chart !== switchTo) {
        this.config = { ...this.config, chart: switchTo };
        await this.save(this.config);
      }
    } finally {
      if (rev !== this.revision)
        for (const i of indices)
          if (this.checked.get(i) === now) this.checked.delete(i);
      this.phase = "";
      this.busy = false;
      if (this.pendingCommand) {
        this.pendingCommand = false;
        await this.tick();
      }
    }
  }
  snapshot(): Snapshot {
    const config = this.config,
      group = selected(config);
    const rows = indices.map((i) => {
      const row = this.rows.get(i) ?? empty(i);
      const imported = this.imports.get(i);
      const useImport =
        !!imported &&
        (row.imported || (!row.analyzed && this.run !== "Scanning"));
      const bars = useImport ? imported : this.bars.get(i);
      const last = bars?.at(-1);
      const quote = useImport ? undefined : this.socket.ticks.get(i);
      const tick =
        quote &&
        seconds() - quote.time < 30 &&
        quote.time >= (last?.time ?? 0) + 60
          ? quote
          : undefined;
      const price = tick?.price ?? last?.close;
      const prior =
        tick?.previous ??
        (last
          ? bars
              ?.slice()
              .reverse()
              .find(
                (b) =>
                  b.time < session(last.time).open &&
                  b.time + 60 === session(b.time).end,
              )?.close
          : undefined);
      const note =
        row.note ??
        (!mapping(config, i, "rest") && !imported
          ? "Missing or duplicate history ID"
          : this.failure.get(i));
      const now = seconds(),
        { open, end, weekend } = session(now);
      const step = config.byIndex[i].primary * 60;
      const latestSignal = row.signals.at(-1);
      const stale =
        !useImport &&
        !row.historical &&
        row.signals.length > 0 &&
        (!this.token ||
          !mapping(config, i, "rest") ||
          this.failure.has(i) ||
          weekend ||
          now < open ||
          now >= end ||
          !bars ||
          !continuousSession(bars, now - 2) ||
          !latestSignal ||
          latestSignal.time <= open ||
          now - 2 >= latestSignal.time + step);
      return {
        ...row,
        ...(stale
          ? { signals: [] as Signal[], status: "Data Unavailable" }
          : {}),
        imported: useImport,
        historical: row.historical || useImport,
        liveBias:
          this.run === "Scanning" &&
          config.execution === executions[0] &&
          group.includes(i) &&
          tick &&
          last &&
          seconds() - tick.time < 30 &&
          tick.time >= last.time + 60
            ? tick.price === last.close
              ? "Flat"
              : tick.price > last.close
                ? "Above 1m close"
                : "Below 1m close"
            : undefined,
        note: stale ? (note ?? "Waiting for current verified candles") : note,
        status: !config.byIndex[i].enabled
          ? "Disabled"
          : !group.includes(i)
            ? "Idle"
            : stale || (row.status === "Idle" && note)
              ? "Data Unavailable"
              : row.status,
        price,
        change: prior && price ? (price / prior - 1) * 100 : undefined,
        tick: tick?.time,
        asOf: last ? last.time + 60 : undefined,
      };
    });
    const chart = config.chart;
    const source =
      (rows.find((r) => r.index === chart)?.imported
        ? this.imports.get(chart)
        : this.bars.get(chart)) ?? [];
    const bars = aggregate(
      source.slice(-2000),
      config.byIndex[chart].primary,
    ).slice(-85);
    const relevant = rows.filter((r) => group.includes(r.index));
    const state =
      this.phase ||
      (this.run === "Scanning" &&
      relevant.length &&
      relevant.every((r) => r.status === "Market Closed")
        ? "Market Closed"
        : this.run);
    return {
      config,
      rows,
      bars,
      state,
      run: this.run,
      connected: !!this.token,
      socket: this.live(chart).socket,
      history: this.history,
      imports: [...this.imports.keys()],
      dailyTrade: this.dailyTrade,
      dailyIssue: this.dailyIssue,
      developing: this.live(chart).developing,
    };
  }
}
