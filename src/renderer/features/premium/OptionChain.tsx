import { useEffect, useState } from "react";
import { indices, type Index } from "../../../shared/indices";
import type { Side } from "../../../shared/premium";
import {
  metrics,
  sensitivity,
  nearest,
  pickStrike,
  type ChainView,
  type Overlay,
  type Leg,
  type ChainIntent,
} from "../../../shared/chain";
import { Button } from "../../components/ui/button";
import { desktop } from "../../services/desktop";
import { StrikeChart, stamp } from "./StrikeChart";
import "./chain.css";

const fmt = (n?: number, precision = 2) =>
  n === undefined
    ? "—"
    : n.toLocaleString("en-IN", { maximumFractionDigits: precision });
const pct = (n?: number) => (n === undefined ? "—" : fmt(n) + "%");
const signed = (n?: number) =>
  n === undefined ? "—" : (n > 0 ? "+" : "") + fmt(n);
function Details({ leg, opposite }: { leg: Leg; opposite?: Leg }) {
  const skew =
    leg.iv !== undefined && opposite?.iv !== undefined
      ? leg.iv - opposite.iv
      : undefined;
  const change = leg.change;
  const [move, setMove] = useState(10);
  const [iv, setIV] = useState(0);
  const [days, setDays] = useState(0);
  const estimate = sensitivity(leg, move, iv, days);
  return (
    <>
      <div className="chain-grid">
        {[
          ["Open interest", fmt(leg.oi)],
          ["OI vs previous", signed(change)],
          ["Day volume", fmt(leg.volume)],
          ["IV", pct(leg.iv)],
          ["IV vs opposite", skew === undefined ? "—" : signed(skew) + " pp"],
          ["Bid / ask", fmt(leg.bid) + " / " + fmt(leg.ask)],
          ["Delta", fmt(leg.delta, 5)],
          ["Gamma", fmt(leg.gamma, 7)],
          ["Theta", fmt(leg.theta, 5)],
          ["Vega", fmt(leg.vega, 5)],
        ].map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      <details>
        <summary>Greeks · Test a small price or IV move</summary>
        <div className="ix-line">
          <label>
            Index points
            <input
              type="number"
              value={move}
              onChange={(e) => setMove(Number(e.target.value))}
            />
          </label>
          <label>
            IV change (pp)
            <input
              type="number"
              step="0.1"
              value={iv}
              onChange={(e) => setIV(Number(e.target.value))}
            />
          </label>
          <label>
            Days elapsed
            <input
              type="number"
              min={0}
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            />
          </label>
          <b>Estimated premium change {signed(estimate)} pts</b>
        </div>
        <p>
          Local approximation using delta, gamma, vega per IV point and theta
          per day. Estimates do not affect entries or exits.
        </p>
      </details>
    </>
  );
}
export function OptionChain({
  scanner,
  algo,
  overlay,
  busy,
}: {
  scanner: () => void;
  algo: (v: ChainIntent) => void;
  overlay?: Overlay;
  busy: boolean;
}) {
  const [index, setIndex] = useState<Index>(overlay?.index ?? indices[0]);
  const [expiry, setExpiry] = useState(overlay?.expiry ?? "");
  const [side, setSide] = useState<Side>(overlay?.side ?? "CE");
  const [strike, pin] = useState<number | undefined>(overlay?.strike);
  const [itm, setItm] = useState(false);
  const [range, limit] = useState(10);
  const [view, setView] = useState<ChainView>();
  const [error, warn] = useState("");
  const [loading, setLoading] = useState(false);
  const [refresh, reload] = useState(0);
  const [paused, pause] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    setView((old) =>
      old?.chain.index === index &&
      old.selected.side === side &&
      old.selected.strike === strike &&
      old.chain.expiry === expiry
        ? old
        : undefined,
    );
    warn("");
    async function read() {
      setLoading(true);
      try {
        const r = await desktop.command({
          type: "optionChain",
          index,
          expiry: expiry || undefined,
          side,
          strike,
          itm,
        });
        if (cancelled) return;
        if (!r.ok || !r.chainView)
          throw Error(r.ok ? "Chain unavailable" : r.error);
        setView(r.chainView);
        warn("");
      } catch (e) {
        if (!cancelled) {
          setView(undefined);
          warn((e as Error).message);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          if (!paused) timer = setTimeout(read, 12000);
        }
      }
    }
    void read();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [index, expiry, side, strike, itm, refresh, paused]);
  const chain = view?.chain;
  const atm = chain && nearest(chain.rows, chain.spot);
  const center = chain && atm ? chain.rows.indexOf(atm) : 0;
  const step =
    chain && atm
      ? Math.abs(
          atm.strike -
            (chain.rows[center + 1] ?? chain.rows[center - 1] ?? atm).strike,
        )
      : 0;
  const rows =
    chain?.rows.slice(Math.max(0, center - range), center + range + 1) ?? [];
  const stats = metrics(rows);
  const selected = chain?.rows.find((r) => r.strike === view?.selected.strike);
  const contract = selected?.[side];
  const matching =
    overlay &&
    overlay.index === index &&
    overlay.expiry === chain?.expiry &&
    overlay.side === side &&
    overlay.strike === selected?.strike
      ? overlay
      : undefined;
  function select(s: Side, k: number) {
    pin(k);
    setSide(s);
    document
      .querySelector(".page.chain")
      ?.scrollTo({ top: 0, behavior: "smooth" });
  }
  const pair =
    chain &&
    (["CE", "PE"] as const).map(
      (s) => pickStrike(chain.rows, chain.spot, s, itm)?.[s],
    );
  return (
    <div className="page ix chain">
      <div className="ix-line">
        <h1>Option chain</h1>
        <b>INDstocks</b>
        <span>
          {loading
            ? "Updating…"
            : paused
              ? "Refresh paused"
              : "Refresh every 12s"}{" "}
          {chain && " · Retrieved " + stamp(chain.received) + " IST"}
        </span>
      </div>
      <section className="ix-panel">
        <div className="ix-line">
          <label>
            Index
            <select
              value={index}
              onChange={(e) => {
                setIndex(indices[e.target.selectedIndex]!);
                setExpiry("");
                pin(undefined);
              }}
            >
              {indices.map((i) => (
                <option key={i}>{i}</option>
              ))}
            </select>
          </label>
          <label>
            Expiry
            <select
              value={expiry}
              onChange={(e) => {
                setExpiry(e.target.value);
                pin(undefined);
              }}
            >
              <option value="">Nearest {chain?.expiries[0] ?? ""}</option>
              {(chain?.expiries ?? (expiry ? [expiry] : [])).map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          <label>
            Strikes
            <select
              value={range}
              onChange={(e) => limit(Number(e.target.value))}
            >
              {[5, 10, 20, 50].map((n) => (
                <option value={n} key={n}>
                  ATM ± {n}
                </option>
              ))}
            </select>
          </label>
          <Button disabled={loading} onClick={() => reload(refresh + 1)}>
            Refresh
          </Button>
          <Button onClick={() => pause(!paused)}>
            {paused ? "Resume" : "Pause refresh"}
          </Button>
          <Button onClick={scanner}>API connection</Button>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!chain && !loading && (
          <p>Use API connection to review access and data settings.</p>
        )}
      </section>
      {chain && view && atm && (
        <>
          <section className="ix-panel">
            <div className="ix-line">
              <b>
                {index} {fmt(chain.spot)}
              </b>
              <span>
                ATM {atm.strike} · {chain.expiry}
              </span>
              <label>
                Auto strike
                <select
                  value={itm ? "ITM" : "ATM"}
                  onChange={(e) => {
                    setItm(e.target.value === "ITM");
                    pin(undefined);
                  }}
                >
                  <option>ATM</option>
                  <option value="ITM">1 step ITM</option>
                </select>
              </label>
              {(["CE", "PE"] as const).map((s, j) => (
                <Button
                  key={s}
                  disabled={!pair?.[j]}
                  variant={
                    side === s && strike === undefined ? "primary" : "default"
                  }
                  onClick={() => {
                    setSide(s);
                    pin(undefined);
                  }}
                >
                  Follow {pickStrike(chain.rows, chain.spot, s, itm)?.strike}{" "}
                  {s}
                </Button>
              ))}
              <Button
                disabled={busy || !step || !pair?.every(Boolean)}
                title={
                  busy
                    ? "Finish the active paper session first"
                    : "Use auto CE/PE selection with this expiry"
                }
                onClick={() => algo({ index, expiry: chain.expiry, itm, step })}
              >
                Use auto pair in Paper Trading
              </Button>
            </div>
            <p>
              Auto follows spot here. The paper strategy uses the last confirmed
              5m index close. A selected table strike stays pinned.
            </p>
            {contract && selected ? (
              <>
                <div className="ix-line">
                  <h2>
                    {selected.strike} {side} · ₹{fmt(contract.price)}
                  </h2>
                  <span>
                    {contract.symbol} · {strike ? "Pinned" : "Auto"}
                  </span>
                </div>
                <Details
                  key={contract.id}
                  leg={contract}
                  opposite={selected[side === "CE" ? "PE" : "CE"]}
                />
                <StrikeChart bars={view.bars} overlay={matching} />
              </>
            ) : null}
            {view.chartError && <p className="error">{view.chartError}</p>}
            {overlay && !matching && (
              <Button
                size="small"
                onClick={() => {
                  setIndex(overlay.index);
                  setExpiry(overlay.expiry);
                  select(overlay.side, overlay.strike);
                }}
              >
                Show paper signal · {overlay.index} {overlay.strike}{" "}
                {overlay.side}
              </Button>
            )}
          </section>
          <section className="ix-panel">
            <div className="ix-line">
              <h2>Visible strikes · {rows.length}</h2>
              <b>OI put/call {fmt(stats.pcr, 3)}</b>
              <span>
                CE / PE volume {fmt(stats.CE.volume)} / {fmt(stats.PE.volume)}
              </span>
            </div>
            <div className="ix-line">
              {(["CE", "PE"] as const).map((s) => (
                <span key={s}>
                  {s} OI {fmt(stats[s].oi)} · Change {signed(stats[s].change)} ·
                  Highest OI strike {fmt(stats[s].peak)}
                </span>
              ))}
            </div>
            <p>
              Choose a CE or PE price for the one-minute chart and contract
              Greeks. OI changes compare with the previous day. IV differences
              use percentage points.
            </p>
            <div className="ix-scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      "CE OI",
                      "Δ OI",
                      "Volume",
                      "IV",
                      "Delta",
                      "CE price",
                      "Strike",
                      "PE price",
                      "Delta",
                      "IV",
                      "Volume",
                      "Δ OI",
                      "PE OI",
                    ].map((h, i) => (
                      <th key={i}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ strike: k, CE, PE }) => (
                    <tr key={k} data-atm={atm.strike === k}>
                      <td>{fmt(CE?.oi)}</td>
                      <td>{signed(CE?.change)}</td>
                      <td>{fmt(CE?.volume)}</td>
                      <td>{pct(CE?.iv)}</td>
                      <td>{fmt(CE?.delta, 4)}</td>
                      <td>
                        <button
                          disabled={!CE}
                          aria-label={k + " CE"}
                          aria-pressed={side === "CE" && selected?.strike === k}
                          onClick={() => select("CE", k)}
                        >
                          {fmt(CE?.price)}
                        </button>
                      </td>
                      <td>
                        <strong>{k}</strong>
                      </td>
                      <td>
                        <button
                          disabled={!PE}
                          aria-label={k + " PE"}
                          aria-pressed={side === "PE" && selected?.strike === k}
                          onClick={() => select("PE", k)}
                        >
                          {fmt(PE?.price)}
                        </button>
                      </td>
                      <td>{fmt(PE?.delta, 4)}</td>
                      <td>{pct(PE?.iv)}</td>
                      <td>{fmt(PE?.volume)}</td>
                      <td>{signed(PE?.change)}</td>
                      <td>{fmt(PE?.oi)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
