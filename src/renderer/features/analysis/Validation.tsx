import { useEffect, useRef, useState } from "react";
import type { Settings } from "../../../shared/research/config";
import {
  validationDefaults,
  type ValidationResult,
} from "../../../shared/research/validation";
import { wilson95 } from "../../../shared/research/performance";
import WorkerFactory from "./validationWorker?worker&inline";

const labels = {
  train: "Train days",
  test: "Test days",
  warmup: "Warm-up days",
  embargo: "Embargo days",
  holdout: "Holdout days",
  minTrades: "Min training trades",
  capital: "Starting ₹",
  fees: "Fees ₹ / trade",
  slip: "Slippage pts / fill",
  stop: "Fixed stop pts",
  t1: "T1 marker pts",
  t2: "T2 exit pts",
};
const money = (p: number | null) =>
  p === null ? "N/A" : "₹" + (p / 100).toFixed(2);
function Metrics({
  title,
  row,
}: {
  title: string;
  row: ValidationResult["holdout"] | undefined;
}) {
  const a = row?.analytics;
  const win = a && a.tradeCount ? a.wins / a.tradeCount : undefined;
  return (
    <div className="research-row">
      <strong>{title}</strong>
      {!row ? (
        " · No eligible training result"
      ) : (
        <>
          <p>
            {row.completeSessions}/{row.sessions} sessions · {row.trades} trades
            · {row.reasons.join(", ")}
          </p>
          {a && win !== undefined && (
            <p>
              Net {money(a.netPaise)} · Expectancy {money(a.expectancyPaise)} ·
              Max drawdown {money(a.maxDrawdownPaise)} · PF{" "}
              {a.profitFactor?.toFixed(2) ?? "N/A"} · Wins{" "}
              {(win * 100).toFixed(1)}% · 95% Wilson CI{" "}
              {wilson95(win, a.tradeCount)
                .map((x) => (100 * x).toFixed(1) + "%")
                .join("–")}
            </p>
          )}
        </>
      )}
    </div>
  );
}
export function Validation({
  settings,
  selected,
}: {
  settings: Settings;
  selected: string[];
}) {
  const [file, choose] = useState<File>();
  const [options, set] = useState(validationDefaults);
  const [result, show] = useState<ValidationResult>();
  const [error, warn] = useState("");
  const [busy, run] = useState(false);
  const worker = useRef<Worker | undefined>(undefined);
  function cancel() {
    worker.current?.terminate();
    worker.current = undefined;
    run(false);
  }
  useEffect(() => {
    cancel();
    show(undefined);
    warn("");
    return () => worker.current?.terminate();
  }, [file, settings, selected, options]);
  function start() {
    if (!file) return;
    show(undefined);
    warn("");
    try {
      const w = (worker.current = new WorkerFactory());
      run(true);
      w.onmessage = ({ data }) => {
        if (w !== worker.current) return;
        cancel();
        show(data.result);
        warn(data.error ?? "");
      };
      w.onerror = () => {
        if (w === worker.current) {
          cancel();
          warn("Validation worker failed");
        }
      };
      w.postMessage({ file, settings, selected, options });
    } catch (e) {
      cancel();
      warn((e as Error).message);
    }
  }
  return (
    <details>
      <summary>Independent option strategy validation · Walk-forward</summary>
      <p>
        Selected rules · No market regime/strategy selection filter or managed
        portfolio risk limits · One lot · Fixed, ATR and swing stops · Full exit
        at T2 or 15 min. Results do not validate the combined pipeline. Spot CSV
        alone is insufficient.
      </p>
      <label>
        Spot + mapped premiums JSON
        <input
          type="file"
          accept=".json"
          disabled={busy}
          onChange={(e) => choose(e.target.files?.[0])}
        />
      </label>
      <details>
        <summary>Costs and chronological splits</summary>
        {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
          <label key={k}>
            {labels[k]}
            <input
              type="number"
              min={0}
              step="any"
              disabled={busy}
              value={options[k]}
              onChange={(e) => set({ ...options, [k]: Number(e.target.value) })}
            />
          </label>
        ))}
      </details>
      <button
        disabled={!busy && (!file || !selected.length)}
        onClick={busy ? cancel : start}
      >
        {busy ? "Cancel validation" : "Run validation"}
      </button>
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          <p>
            {result.scope.mode === "INDEPENDENT_STRATEGY_PREMIUM_RESEARCH" &&
              "Independent rule results · Not combined-system performance · "}
            {result.instrument} · {result.source.classification} ·{" "}
            {result.source.datasetId} · {result.source.source}
          </p>
          <p>
            {result.tested}/{result.folds} folds selected a candidate · Holdout
            selection {result.winner}
          </p>
          {result.issues.length > 0 && <p>{result.issues.join(" · ")}</p>}
          <Metrics title="Out of sample" row={result.oos} />
          <Metrics title="Final holdout" row={result.holdout} />
          <Metrics title="Holdout · increased costs" row={result.stress} />
          <details>
            <summary>Development ranking</summary>
            {result.training.map((t) => (
              <Metrics key={t.label} title={t.label} row={t.metrics} />
            ))}
          </details>
        </>
      )}
    </details>
  );
}
