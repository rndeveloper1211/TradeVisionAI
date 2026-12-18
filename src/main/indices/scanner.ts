import {
  dateIST,
  type PremiumBar,
  type premiumFeed,
} from "../../shared/premium";
import { OptionService } from "./chain";
import {
  selectPair,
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
      this.dailyTrade = this.lock?.load(day);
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
        fresh && bar && bar.time === Math.floor(seconds() / 60) * 60
          ? bar
          : undefined,
    };
  }
  async enrich(batch: Candidate[]) {
    const service = this.options;
    if (!this.token || this.dailyTrade) return;
    await Promise.all(
      [...new Set(batch.map((c) => c.index))].map(async (index) => {
        try {
          const chain = await service.chain(
            this.token,
            index,
            undefined,
            seconds(),
          );
          if (service === this.options)
            for (const c of batch)
              if (c.index === index) c.option = confirms(chain, c, seconds());
        } catch {
          for (const c of batch) if (c.index === index) c.option = false;
        }
      }),
    );
  }
  selectPaper(batch: Candidate[], now = seconds()) {
    this.resetDay(now);
    if (this.dailyTrade || this.dailyIssue) return;
    const best = chooseDailyTrade(undefined, batch, now);
    if (!best) return;
    try {
      this.lock?.save(tradingDay(now), best);
    } catch {
      this.dailyIssue = "Cannot save paper lock. Alert withheld.";
      return;
    }
    this.dailyTrade = best;
    const c = this.config,
      o = c.byIndex[best.index];
    if (
      o.alerts &&
      (c.allAlerts || c.alertList.includes(best.index)) &&
      (!rules.some((r) => r === best.strategy) ||
        o.alertRules.some((r) => r === best.strategy))
    )
      this.notify(best);
    return best;
  }
  get generation() {
    return this.revision;
  }
  private options = new OptionService();
  async researchHistory(wanted: Index[], now: number) {
    const token = this.token,
      service = this.options;
    if (!token) throw Error("Connect INDstocks in Index Scanner first.");
    const codes = new Map<Index, string>();
    for (const index of wanted) {
      const code = mapping(this.config, index, "rest");
      if (!code) continue;
      let id: string;
      try {
        id = await service.indexHistoryId(token, index, now);
      } catch (error) {
        if ((error as Error).message.startsWith("No unique INDstocks index"))
          continue;
        throw error;
      }
      if (code === prefix(index) + "_" + id) codes.set(index, code);
    }
    if (service !== this.options) throw Error("Connection changed.");
    for (const i of codes.keys())
      this.researchWatch.set(
        i,
        now + Math.max(90, this.config.byIndex[i].primary * 60 + 15),
      );
    const series = await this.feed.read(token, [...codes.values()], now);
    if (service !== this.options || token !== this.token)
      throw Error("Connection changed.");
    return new Map(
      wanted.map((i) => [i, series.get(codes.get(i) ?? "") ?? []]),
    );
  }
  async optionChain(q: typeof chainRequest._output, now = seconds()) {
    const service = this.options;
    const result = await service.view(this.token, q, now, this.feed);
    if (this.options !== service) throw Error("Session changed");
    return result;
  }
  async autoPremium(q: typeof autoRequest._output, now = seconds()) {
    const token = this.token,
      service = this.options;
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
    const [chain, snap] = await Promise.all([
      service.chain(token, q.index, q.expiry, now),
      this.feed.read(token, [code], Math.min(end + 2, now), open),
    ]);
    if (this.options !== service) throw Error("Session changed");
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
    const token = this.token;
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
    const segment = prefix(q.index) === "NIDX" ? "NFO_" : "BFO_";
    const ids = [code, segment + q.CE.id, segment + q.PE.id];
    const result = await this.feed.read(
      token,
      knownSpot ? ids.slice(1) : ids,
      Math.min(end + 2, now),
      open,
    );
    if (this.token !== token) throw Error("Session changed");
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
            this.failure.delete(i);
          }
        }
      }
      if (
        old.follow !== this.config.follow ||
        old.mode !== this.config.mode ||
        old.single !== this.config.single ||
        old.execution !== this.config.execution ||
        JSON.stringify(old.multiple) !== JSON.stringify(this.config.multiple) ||
        (this.config.follow && old.chart !== this.config.chart) ||
        JSON.stringify(old.byIndex) !== JSON.stringify(this.config.byIndex)
      ) {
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
        if (!mapping(this.config, i, "stream")) this.socket.ticks.delete(i);
      }
      await this.save(this.config);
    } else if (cmd.type === "indexConnect") {
      this.dispose();
      this.token = cmd.token;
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
          latest + 60 < Math.floor((now - 2) / 60) * 60 && now - checked >= 12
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
              ? Math.max(open, oldest - 300)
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
              this.bars.delete(i);
              this.failure.set(i, (e as Error).message);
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
              this.bars.set(
                i,
                from && previous
                  ? [
                      ...previous.filter((b) => b.time < from),
                      ...bars.filter((b) => b.time >= from),
                    ].slice(-2600)
                  : bars,
              );
              this.failure.delete(i);
            } else {
              this.bars.delete(i);
              this.failure.set(i, "No provider data for this instrument");
            }
          }
        } catch (e) {
          if (rev !== this.revision) return;
          this.retry = now + 15;
          for (const i of need)
            this.failure.set(
              i,
              e instanceof Error ? e.message : "Disconnected",
            );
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
      if (dailyCandidates.length) {
        await this.enrich(dailyCandidates);
        if (rev !== this.revision) return;
        const best = this.selectPaper(dailyCandidates, seconds());
        if (best && c.switchChart && !c.follow) switchTo = best.index;
      }
      if (switchTo && this.config.chart !== switchTo) {
        this.config = { ...this.config, chart: switchTo };
        await this.save(this.config);
      }
    } finally {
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
      return {
        ...row,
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
        note,
        status: !config.byIndex[i].enabled
          ? "Disabled"
          : !group.includes(i)
            ? "Idle"
            : row.status === "Idle" && note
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
