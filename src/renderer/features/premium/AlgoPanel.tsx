import ReplayWorker from "./replayWorker?worker&inline";
import { useEffect, useRef, useState } from "react";
import {
  AlgoSession,
  algoModes,
  type AlgoMode,
  type AlgoView,
} from "../../../shared/algo";
import {
  dateIST,
  premiumFeed,
  premiumSettings,
  targets,
  type PremiumBar,
} from "../../../shared/premium";
import type { ChainIntent, Overlay, Pair } from "../../../shared/chain";
import type { Bar } from "../../../shared/indices";
import { StrikeChart } from "./StrikeChart";
import { desktop } from "../../services/desktop";
import { Button } from "../../components/ui/button";
import { loadPremiumSettings } from "./PremiumPanel";
import "../indices/indices.css";
import "./algo.css";
import { RiskControls } from "./RiskControls";
import {
  readLivePaperRecord,
  livePaperRecord,
  resumeLivePaper,
} from "../../../shared/paper-recovery";
import {
  ManagedPaper,
  riskDefaults,
  riskSettings,
} from "../../../shared/managed-paper";
import {
  createDailyRiskState,
  type DailyRiskState,
} from "../../../shared/risk";

const ledgerKey = "tradevision.live.paper.risk.v1";
const configKey = "tradevision.paper.risk.settings.v1";
function savedRisk() {
  try {
    return riskSettings.parse(
      JSON.parse(localStorage.getItem(configKey) ?? "null"),
    );
  } catch {
    return riskDefaults;
  }
}
const haltKey = "tradevision.paper.halted";
function savedLiveRecord(now: number) {
  return readLivePaperRecord(localStorage.getItem(ledgerKey), now);
}

const seconds = () => Math.floor(Date.now() / 1000);
const clock = (v?: number) =>
  v ? new Date((v + 19800) * 1000).toISOString().slice(11, 19) : "—";
const money = (v?: number) =>
  v === undefined
    ? "—"
    : (v < 0 ? "−" : "") +
      "₹" +
      Math.abs(v).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
const labels = [
  "Choose a virtual CE or PE entry. P&L and exits update automatically.",
  "Review a confirmed signal. Confirm or skip the entry. Exits are automatic.",
  "The strategy handles virtual entries and exits on completed candles.",
];
type RecordEntry = {
  strategy?: string;
  fees?: number;
  signalTime?: number;
  entryTime?: number;
  mode: AlgoMode;
  source: string;
  day: string;
  index: string;
  contract: string;
  entry: number;
  exit: number;
  net: number;
  reason: string;
  time: number;
};
const historyKey = "tradevision.paper.journal.v1";
function journal(): RecordEntry[] {
  try {
    const a = JSON.parse(localStorage.getItem(historyKey) ?? "[]");
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
}
export function AlgoPanel({
  visible,
  settings,
  scanner,
  report,
  intent,
  consume,
  onOverlay,
}: {
  intent?: ChainIntent;
  consume: (v: undefined) => void;
  onOverlay: (value: Overlay | undefined) => void;
  visible: boolean;
  settings: () => void;
  scanner: () => void;
  report: (state: string) => void;
}) {
  const [options, setOptions] = useState(loadPremiumSettings);
  const [managed, enable] = useState(
    () => localStorage.getItem(configKey) !== null,
  );
  const [risk, configure] = useState(savedRisk);
  const [halted, halt] = useState(() => localStorage.getItem(haltKey) === "1");
  const [ledger, showLedger] = useState<DailyRiskState>();
  const storageFailed = useRef(false);
  const activePair = useRef<Pair | undefined>(undefined);
  const [savedOpen, setSavedOpen] = useState(() => {
    try {
      return savedLiveRecord(seconds()).ledger.positions.length > 0;
    } catch {
      return true;
    }
  });
  const [mode, select] = useState<AlgoMode>(algoModes[0]);
  const [automatic, setAutomatic] = useState(true);
  const [selection, setSelection] = useState<ChainIntent>();
  const [resolved, showPair] = useState<Pair>();
  const [chart, draw] = useState<Bar[]>([]);
  const [indexBars, setIndexBars] = useState<Bar[]>();
  const [preview, setPreview] = useState("");
  const [live, source] = useState(false);
  const [fileName, nameFile] = useState("");
  const [days, dates] = useState<string[]>([]);
  const [day, choose] = useState("");
  const [busy, loading] = useState(false);
  const [pair, assign] = useState({
    expiry: "",
    ce: "",
    pe: "",
    ceStrike: "",
    peStrike: "",
  });
  const [view, display] = useState<AlgoView>();
  const [error, warn] = useState("");
  const [history, save] = useState(journal);
  const [playing, play] = useState(false);
  const session = useRef<AlgoSession | null>(null);
  const rows = useRef<PremiumBar[]>([]);
  const running = !!view && !["Stopped", "Closed"].includes(view.phase);
  const frozen = running || busy;
  const valid = premiumSettings.safeParse(options).success;
  const levels = valid ? targets(options) : undefined;
  const request = premiumFeed.safeParse({
    type: "premiumFeed",
    index: options.index,
    expiry: pair.expiry,
    CE: { id: pair.ce, strike: Number(pair.ceStrike) },
    PE: { id: pair.pe, strike: Number(pair.peStrike) },
  });
  useEffect(() => {
    if (!visible || running) return;
    const saved = { ...loadPremiumSettings() };
    if (intent) {
      setSelection(intent);
      consume(undefined);
      setAutomatic(true);
      source(true);
      reset();
    }
    const chosen = intent ?? (live && automatic ? selection : undefined);
    if (chosen) {
      if (saved.index !== chosen.index) saved.lotSize = 0;
      saved.index = chosen.index;
      saved.itm = saved.strategy === "Big Bar EMA 9/15" || chosen.itm;
      saved.step = chosen.step;
    }
    if (saved.index !== options.index) {
      rows.current = [];
      nameFile("");
      dates([]);
      choose("");
      assign({ expiry: "", ce: "", pe: "", ceStrike: "", peStrike: "" });
    }
    setOptions(saved);
  }, [
    visible,
    running,
    options.index,
    intent,
    selection,
    live,
    automatic,
    consume,
  ]);
  useEffect(() => {
    const signal = view?.signal;
    onOverlay(
      live && signal
        ? {
            index: options.index,
            side: signal.side,
            strike: signal.strike,
            expiry: signal.expiry,
            signalTime: signal.time,
            trade: view?.trade,
          }
        : undefined,
    );
  }, [live, view, options.index, onOverlay]);
  useEffect(() => {
    report(running ? view!.phase : "");
  }, [running, view, report]);
  function sync(s: AlgoSession, dataPair?: Pair) {
    if (session.current !== s) return;
    const v = s.view;
    if (dataPair) activePair.current = dataPair;
    if (s.risk) {
      showLedger(s.risk.ledger);
      if (s.live)
        try {
          localStorage.setItem(
            ledgerKey,
            JSON.stringify(livePaperRecord(s, activePair.current)),
          );
          setSavedOpen(s.risk.hasOpenPosition);
        } catch {
          storageFailed.current = true;
          warn(
            "Paper ledger storage failed. Further managed live sessions blocked.",
          );
        }
    }
    display({ ...v });
    draw(s.chartBars());
    if (s.options.strategy === "Big Bar EMA 9/15") setIndexBars(s.indexChart());
    if (v.phase === "Confirm entry" || v.phase === "Data unavailable")
      play(false);
    if (v.phase === "Stopped" || v.phase === "Closed") {
      session.current = null;
      play(false);
      const t = v.trade;
      if (t?.net !== undefined) {
        const entry: RecordEntry = {
          strategy: s.mode === algoModes[0] ? "Manual" : s.options.strategy,
          signalTime: v.signal?.time,
          entryTime: t.entryTime,
          fees: s.options.fees,
          mode: s.mode,
          source: s.live ? "INDstocks" : "CSV",
          index: s.options.index,
          day: s.day,
          contract: t.strike + " " + t.side + " · " + t.expiry,
          entry: t.entry!,
          exit: t.exit!,
          net: t.net,
          reason: t.approvedLots
            ? t.status + " · Managed · " + t.approvedLots + " lots"
            : t.status,
          time: t.exitTime!,
        };
        const updated = [entry, ...journal()].slice(0, 200);
        save(updated);
        localStorage.setItem(historyKey, JSON.stringify(updated));
      }
    }
  }
  function action(fn: (s: AlgoSession) => void) {
    const s = session.current;
    if (!s) return;
    try {
      warn("");
      fn(s);
      sync(s);
    } catch (e) {
      warn((e as Error).message);
    }
  }
  function decide(confirmed: boolean) {
    action((s) => {
      s.decide(confirmed, now());
      if (!live) play(true);
    });
  }
  function step() {
    action((s) => s.advance(s.view.time + 60));
  }
  useEffect(() => {
    if (!playing || live || !running) return;
    const timer = setInterval(step, 1000);
    return () => clearInterval(timer);
  }, [playing, live, running]);
  useEffect(() => {
    if (!live || !running || (!automatic && !request.success)) return;
    let q: Pair | undefined = automatic ? undefined : request.data;
    const s = session.current!;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const locked = !!s.view.signal;
        const r = await desktop.command(
          q && (!automatic || locked)
            ? q
            : {
                type: "autoPremium",
                index: options.index,
                itm: options.itm,
                step: options.step,
                expiry: q?.expiry ?? selection?.expiry,
              },
        );
        if (cancelled || s !== session.current) return;
        if (!r.ok || !r.premium?.length)
          throw Error(r.ok ? "No option candles" : r.error);
        const now = seconds();
        if (dateIST(now) !== s.day)
          throw Error("Session date changed. Stop and review this session.");
        if (r.autoPair) {
          if (s.view.signal && !locked) {
            timer = setTimeout(poll, 1000);
            return;
          }
          q = r.autoPair;
          showPair(q);
        }
        if (s.risk) {
          if (!q) throw Error("Missing contract feed");
          s.bindFeed(q);
        }
        s.ingest(r.premium, !!r.autoPair);
        s.advance(Math.floor((now - 2) / 60) * 60, now);
        warn("");
        sync(s, q);
      } catch (e) {
        if (!cancelled && session.current === s)
          warn((e as Error).message + " · Data unavailable, retrying");
      }
      if (!cancelled && session.current === s) timer = setTimeout(poll, 12000);
    }
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [running, live, options, pair, automatic, selection]);
  function reset() {
    showLedger(undefined);
    warn("");
    display(undefined);
    draw([]);
    setIndexBars(undefined);
    setPreview("");
    showPair(undefined);
    play(false);
  }
  function resumeSaved() {
    try {
      const { session: s, pair: p } = resumeLivePaper(
        savedLiveRecord(seconds()),
        seconds(),
      );
      source(true);
      enable(true);
      setAutomatic(false);
      setOptions(s.options);
      select(s.mode);
      configure(s.risk!.settings);
      assign({
        expiry: p.expiry,
        ce: p.CE.id,
        pe: p.PE.id,
        ceStrike: String(p.CE.strike),
        peStrike: String(p.PE.strike),
      });
      showPair(p);
      session.current = s;
      sync(s, p);
      warn("");
    } catch (e) {
      warn((e as Error).message);
    }
  }
  function start() {
    try {
      // A missing checkpoint or an interrupted position blocks BOTH managed
      // and unmanaged new live sessions; restart/rollover cannot clear it.
      const stored = live ? savedLiveRecord(seconds()) : undefined;
      if (stored?.ledger.positions.length)
        throw Error(
          "Unresolved managed position. Resume or reconcile before any new live paper entry.",
        );
      if (live && storageFailed.current)
        throw Error("Paper ledger unavailable.");
      reset();
      activePair.current = undefined;
      const today = live ? dateIST(seconds()) : day;
      if (halted || localStorage.getItem(haltKey) === "1")
        throw Error("Entries paused.");
      if (managed && !riskSettings.safeParse(risk).success)
        throw Error("Check risk limits, amounts and periods.");
      if (managed && live && storageFailed.current)
        throw Error("Paper ledger unavailable.");
      const state = managed
        ? live
          ? stored!.ledger
          : createDailyRiskState(Date.parse(today + "T09:15:00+05:30") / 1000)
        : undefined;
      const s = new AlgoSession(
        mode,
        options,
        today,
        live,
        state ? new ManagedPaper(risk, state) : undefined,
      );
      if (live) {
        if (
          !automatic &&
          (!request.success || pair.ce === pair.pe || pair.expiry < today)
        )
          throw Error("Verify both contracts and expiry.");
        if (seconds() >= s.cutoff || seconds() < s.view.time)
          throw Error("Outside the selected session. Use CSV replay.");
      } else {
        s.ingest(rows.current);
        s.advance(s.view.time + 60);
      }
      if (managed) localStorage.setItem(configKey, JSON.stringify(risk));
      else localStorage.removeItem(configKey);
      session.current = s;
      sync(s);
      if (!live && mode !== algoModes[0]) play(true);
    } catch (e) {
      warn((e as Error).message);
    }
  }
  function importFile(file?: File) {
    reset();
    dates([]);
    choose("");
    rows.current = [];
    nameFile("");
    if (!file) return;
    if (file.size > 40000000) {
      warn("CSV exceeds 40 MB");
      return;
    }
    let worker: Worker;
    try {
      worker = new ReplayWorker();
    } catch {
      warn("Cannot start CSV reader. Restart TradeVision AI and try again.");
      return;
    }
    loading(true);
    const done = () => {
      loading(false);
      worker.terminate();
    };
    worker.onerror = worker.onmessageerror = () => {
      done();
      warn("CSV reader failed");
    };
    worker.onmessage = ({ data }) => {
      done();
      if (data.error) {
        warn(data.error);
        return;
      }
      nameFile(file.name);
      rows.current = data.rows;
      const list = [
        ...new Set(rows.current.map((b) => dateIST(b.time))),
      ].sort();
      dates(list);
      choose(list.at(-1) ?? "");
    };
    try {
      worker.postMessage({ file, algo: true });
    } catch {
      done();
      warn("Cannot read the selected CSV. Select the file again.");
    }
  }
  const c = view?.signal,
    t = view?.trade;
  const now = () => (live ? seconds() : view!.time);
  const pending = view?.phase === "Confirm entry";
  const open = view?.phase === "Open";
  const unavailable = view?.phase === "Data unavailable";
  const contracts = session.current?.previewContracts() ?? [];
  const selected = contracts.includes(preview) ? preview : contracts[0];
  return !visible ? null : (
    <div className="page ix algo">
      <div className="ix-line">
        <h1>Algo trading</h1>
        <b>Simulation only</b>
        <span>Virtual positions · No broker orders</span>
      </div>
      <div className="algo-modes">
        {algoModes.map((m, j) => (
          <button
            type="button"
            key={m}
            aria-pressed={m === mode}
            disabled={frozen}
            onClick={() => {
              reset();
              select(m);
            }}
          >
            <strong>{m}</strong>
            <small>{labels[j]}</small>
          </button>
        ))}
      </div>
      <section className="ix-panel">
        <div className="ix-line">
          <h2>{options.index}</h2>
          {options.strategy === "Big Bar EMA 9/15" && (
            <b>
              Big Bar EMA 9/15 · Fresh crossover · Semi-Auto or Fully Automatic
              for signals
            </b>
          )}
          <b>
            {options.opening
              ? "Opening · 09:30 cutoff"
              : "Intraday · 15:30 cutoff"}
          </b>
          <span>
            {managed ? "Max " : ""}
            {options.lots} lots × {options.lotSize || "?"} units ·{" "}
            {options.itm ? "ITM" : "ATM"} · {options.hold}m max hold
          </span>
          <Button disabled={frozen} onClick={settings}>
            Strategy settings
          </Button>
        </div>
        <p>
          {valid && levels
            ? (managed && risk.stop !== "FIXED"
                ? risk.stop + " stop · "
                : "Stop −" + options.stop + " pts · ") +
              (options.goalMode
                ? "Goal +" +
                  (options.stretchMode ? levels.second : levels.first)
                : "Targets +" +
                  options.t1 +
                  " / +" +
                  options.t2 +
                  (options.split ? " · Split lots" : " · Exit at T2")) +
              " · Costs " +
              money(options.fees) +
              " per trade · Slippage " +
              options.slip +
              " pts per fill"
            : "Enter the verified lot size and strike interval in Strategy settings first."}
        </p>
      </section>
      <RiskControls
        value={risk}
        change={configure}
        enabled={managed}
        enable={(b) => {
          reset();
          enable(b);
        }}
        disabled={frozen}
        halted={halted}
        live={live}
        ledger={ledger}
        toggle={() => {
          halt(!halted);
          if (
            !halted &&
            session.current &&
            !session.current.risk?.hasOpenPosition &&
            !session.current.view.trade?.entry
          )
            action((s) => s.stop());
          try {
            localStorage.setItem(haltKey, halted ? "0" : "1");
          } catch {
            warn("Could not persist the entry pause.");
          }
        }}
      />
      <section className="ix-panel">
        <div className="ix-line">
          <label>
            Market data{" "}
            <select
              disabled={frozen}
              value={live ? "live" : "csv"}
              onChange={(e) => {
                reset();
                source(e.target.value === "live");
              }}
            >
              <option value="csv">Historical CSV replay</option>
              <option value="live">INDstocks · Today</option>
            </select>
          </label>
          {!live ? (
            <>
              <input
                key={options.index}
                aria-label="Algo session CSV"
                type="file"
                accept=".csv"
                disabled={frozen}
                onChange={(e) => importFile(e.target.files?.[0])}
              />
              {fileName && <span>Loaded · {fileName}</span>}
              {!!days.length && (
                <label>
                  Session
                  <select
                    disabled={frozen}
                    value={day}
                    onChange={(e) => {
                      reset();
                      choose(e.target.value);
                    }}
                  >
                    {days.map((d) => (
                      <option key={d}>{d}</option>
                    ))}
                  </select>
                </label>
              )}
            </>
          ) : (
            <>
              <Button onClick={scanner}>Index Scanner</Button>
              <label>
                <input
                  type="checkbox"
                  checked={automatic}
                  disabled={frozen}
                  onChange={(e) => {
                    reset();
                    setAutomatic(e.target.checked);
                  }}
                />
                Auto contracts
              </label>
              {automatic ? (
                <>
                  <span>
                    {selection?.expiry ?? "Nearest expiry"} ·{" "}
                    {options.itm ? "ITM" : "ATM"}
                  </span>
                  {selection && (
                    <Button
                      disabled={frozen}
                      onClick={() => {
                        reset();
                        setSelection(undefined);
                      }}
                    >
                      Use strategy defaults
                    </Button>
                  )}
                  <label>
                    Units per lot
                    <input
                      type="number"
                      disabled={frozen}
                      min="1"
                      value={options.lotSize || ""}
                      onChange={(e) => {
                        reset();
                        setOptions({
                          ...options,
                          lotSize: Number(e.target.value),
                        });
                      }}
                    />
                  </label>
                  {resolved && (
                    <b>
                      {resolved.expiry} · {resolved.CE.strike} CE /{" "}
                      {resolved.PE.strike} PE
                    </b>
                  )}
                </>
              ) : (
                (["expiry", "ce", "ceStrike", "pe", "peStrike"] as const).map(
                  (k, j) => (
                    <label key={k}>
                      {
                        ["Expiry", "CE ID", "CE strike", "PE ID", "PE strike"][
                          j
                        ]
                      }
                      <input
                        type={k === "expiry" ? "date" : "text"}
                        inputMode={k === "expiry" ? undefined : "numeric"}
                        disabled={frozen}
                        value={pair[k]}
                        onChange={(e) => {
                          reset();
                          assign({ ...pair, [k]: e.target.value });
                        }}
                      />
                    </label>
                  ),
                )
              )}
            </>
          )}
        </div>
        <p>
          {live
            ? "Connect and set the index history ID in Index Scanner. Verify lot size. Auto selection locks the contracts at signal time. Checks completed minutes every 12s while the app is open. Confirmations expire at the next minute."
            : "Use the Backtesting CSV format with 1m INDEX and option rows. Replay advances one minute per second and pauses for confirmation."}
        </p>
      </section>
      <section className="ix-panel">
        <div className="ix-line">
          <h2 role="status">{view?.phase ?? "Ready"}</h2>
          <b>{view ? clock(view.time) + " IST" : ""}</b>
          {!running ? (
            <Button
              variant="primary"
              disabled={
                (live && savedOpen) ||
                halted ||
                busy ||
                !valid ||
                (live ? !automatic && !request.success : !day)
              }
              onClick={start}
            >
              {busy ? "Reading…" : "Start session"}
            </Button>
          ) : (
            <>
              {!live && (
                <>
                  <Button
                    disabled={pending || unavailable}
                    onClick={() => play(!playing)}
                  >
                    {playing ? "Pause replay" : "Play replay"}
                  </Button>
                  <Button
                    disabled={playing || pending || unavailable}
                    onClick={step}
                  >
                    Next minute
                  </Button>
                </>
              )}
              {open ? (
                <Button
                  variant="danger"
                  disabled={view?.exitAt !== undefined}
                  onClick={() => action((s) => s.exit(now()))}
                >
                  {view?.exitAt ? "Exit queued" : "Exit virtual position"}
                </Button>
              ) : session.current?.risk?.hasOpenPosition ? null : (
                <Button onClick={() => action((s) => s.stop())}>
                  {unavailable ? "End incomplete session" : "Stop session"}
                </Button>
              )}
            </>
          )}
        </div>
        {!running && savedOpen && (
          <p role="alert">
            A saved managed position requires reconciliation.{" "}
            <Button onClick={resumeSaved}>Resume saved position</Button>
          </p>
        )}
        {unavailable && session.current?.risk?.hasOpenPosition && (
          <p role="alert">
            Managed position retained. Wait for missing candles or explicitly
            reconcile at a fresh identified premium close.
            <Button
              onClick={() => action((s) => s.reconcileAtFreshQuote(now()))}
            >
              Protective quote exit
            </Button>
            {!live && <Button onClick={step}>Retry next minute</Button>}
          </p>
        )}
        {error && live && open && !session.current?.risk?.hasOpenPosition && (
          <Button onClick={() => action((s) => s.abandon())}>
            End without a fill
          </Button>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <p>
          {view?.note ??
            "One trade per run. Entry uses the next eligible candle open. Fills appear after its close."}
        </p>
        {t?.approvedLots && (
          <p>
            Approved lots {t.approvedLots} · Current stop {money(t.stop)}
          </p>
        )}
        {!!view?.choices.length && (
          <div className="ix-line">
            {view.choices.map((v) => (
              <Button
                key={v.side + v.strike}
                onClick={() => action((s) => s.buy(v, now()))}
              >
                Buy {v.strike} {v.side} · {money(v.price)}
              </Button>
            ))}
          </div>
        )}
        {c && (
          <div className="ix-line">
            <b>
              {c.strike} {c.side} · {c.expiry}
            </b>
            <span>
              Signal {clock(c.time)} · {money(c.price)}
            </span>
            {pending && (
              <>
                <Button variant="primary" onClick={() => decide(true)}>
                  Confirm entry
                </Button>
                <Button onClick={() => decide(false)}>Skip signal</Button>
              </>
            )}
            {view?.at && <span>Entry window {clock(view.at)}</span>}
          </div>
        )}
        {t && (
          <div className="algo-values">
            {[
              ["Entry", money(t.entry)],
              ["Stop", money(t.stop)],
              ["Target 1", money(t.t1)],
              ["Target 2", money(t.t2)],
              ["Exit by", clock(t.deadline)],
              [
                t.net === undefined ? "Last mark" : "Exit",
                money(t.exit ?? t.mark),
              ],
              [
                t.net === undefined ? "Estimated P&L" : "Net P&L",
                money(t.net ?? t.openNet),
              ],
            ].map(([k, v]) => (
              <div key={k}>
                <span>{k}</span>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
        )}
        {view?.phase === "Scanning" &&
          (selected ? (
            <>
              <label>
                Premium preview{" "}
                <select
                  aria-label="Premium preview"
                  value={selected}
                  onChange={(e) => setPreview(e.target.value)}
                >
                  {contracts.map((id) => (
                    <option key={id} value={id}>
                      {id.replace("/", " ")}
                    </option>
                  ))}
                </select>
              </label>
              <StrikeChart bars={session.current!.chartBars(selected)} />
            </>
          ) : (
            <p>Waiting for a completed option candle.</p>
          ))}
        {c && (
          <StrikeChart
            bars={chart}
            overlay={{
              index: options.index,
              side: c.side,
              strike: c.strike,
              expiry: c.expiry,
              signalTime: c.time,
              trade: t,
            }}
          />
        )}
        {view &&
          options.strategy === "Big Bar EMA 9/15" &&
          (indexBars?.length ? (
            <StrikeChart bars={indexBars} indexName={options.index} />
          ) : (
            <p>
              {indexBars
                ? "Waiting for the first completed 5m index candle."
                : "EMA unavailable until continuous index data arrives from 09:15 IST."}
            </p>
          ))}
        {open && (
          <p>
            {t?.remainingLots} lots open · P&L includes estimated exit costs and
            any partial fills.
          </p>
        )}
        {unavailable && (
          <p>Missing bar or invalid price. No outcome will be assumed.</p>
        )}
      </section>
      <section className="ix-panel">
        <div className="ix-line">
          <h2>Virtual trade journal</h2>
          <span>{history.length} closed runs · Includes repeated replays</span>
        </div>
        {!history.length ? (
          <p>No closed virtual trades yet.</p>
        ) : (
          <div className="ix-scroll">
            <table>
              <thead>
                <tr>
                  {[
                    "Session",
                    "Mode",
                    "Source",
                    "Index",
                    "Contract",
                    "Strategy",
                    "Signal IST",
                    "Entry IST",
                    "Fees ₹",
                    "Entry",
                    "Exit",
                    "Reason",
                    "Net P&L",
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {history.map((r, i) => (
                  <tr key={i}>
                    <td>
                      {r.day} · {clock(r.time)}
                    </td>
                    <td>{r.mode}</td>
                    <td>{r.source}</td>
                    <td>{r.index}</td>
                    <td>{r.contract}</td>
                    <td>{r.strategy ?? "—"}</td>
                    <td>{clock(r.signalTime)}</td>
                    <td>{clock(r.entryTime)}</td>
                    <td>{r.fees === undefined ? "—" : money(r.fees)}</td>
                    <td>{money(r.entry)}</td>
                    <td>{money(r.exit)}</td>
                    <td>{r.reason}</td>
                    <td>{money(r.net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
