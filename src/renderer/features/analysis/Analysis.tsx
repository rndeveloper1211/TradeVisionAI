import {
  BrainCircuit,
  ChevronDown,
  ImageIcon,
  PanelRightClose,
} from "lucide-react";
import { Button } from "../../components/ui/button";
import type {
  DailyLevels,
  DailyLevelsStatus,
  FiveMinuteStatus,
  Frame,
  Scan,
} from "../../../shared/schemas/ipc";
import { candleMidpoint } from "../../../shared/utils/chart-ohlc";
const groups = [
  [
    "Market overview",
    [
      "Instrument",
      "Timeframe",
      "Market direction",
      "Market sentiment",
      "Momentum condition",
      "Volatility condition",
      "Data freshness",
    ],
  ],
  [
    "Important levels",
    [
      "Previous Day High",
      "Previous Day Low",
      "Previous Day Close",
      "Previous Day Midpoint",
      "Day High",
      "Day Low",
      "Support",
      "Resistance",
      "Opening Range High",
      "Opening Range Low",
      "Supply zones",
      "Demand zones",
    ],
  ],
  [
    "Smart Money Concepts",
    [
      "Buy-side liquidity",
      "Sell-side liquidity",
      "Liquidity sweep",
      "Potential stop-loss hunt",
      "Equal highs and lows",
      "Fair Value Gap",
      "Bullish order blocks",
      "Bearish order blocks",
      "Break of Structure",
      "Change of Character",
      "Inducement",
      "Premium and discount zones",
      "Breakout and retest",
      "Fake breakout risk",
    ],
  ],
  [
    "Option chain and OI",
    [
      "Call OI",
      "Put OI",
      "Change in OI",
      "PCR",
      "OI buildup",
      "OI unwinding",
      "Strike-wise support and resistance",
      "Data timestamp",
    ],
  ],
  [
    "Trade setup",
    [
      "Setup name",
      "Setup direction",
      "Entry zone",
      "Entry confirmation",
      "Stop loss",
      "Target 1",
      "Target 2",
      "Risk-reward ratio",
      "Setup invalidation",
      "Setup confidence score",
      "Estimated probability",
      "Expected momentum",
      "Reasons supporting the setup",
      "Reasons against the setup",
      "CE / PE / WAIT / NO TRADE",
    ],
  ],
] as const;
const dailyFields: Partial<
  Record<string, keyof Omit<DailyLevels, "session" | "symbol">>
> = {
  "Previous Day High": "high",
  "Previous Day Low": "low",
  "Previous Day Close": "close",
  "Previous Day Midpoint": "midpoint",
};
export function Analysis({
  research,
  frame,
  scan,
  dailyLevels,
  orb,
  bigbar,
  sweep,
  scalp,
  fvg,
  standalone = false,
  onCollapse,
}: {
  research?: import("react").ReactNode;
  frame: Frame | null;
  scan: Scan;
  dailyLevels?: DailyLevelsStatus;
  orb?: FiveMinuteStatus;
  bigbar?: FiveMinuteStatus;
  sweep?: FiveMinuteStatus;
  scalp?: FiveMinuteStatus;
  fvg?: FiveMinuteStatus;
  standalone?: boolean;
  onCollapse?: () => void;
}) {
  const ohlc = scan.analysisData;
  const plotted =
    dailyLevels?.state === "plotted" ? dailyLevels.levels : undefined;
  return (
    <section
      className={standalone ? "analysis standalone" : "analysis"}
      aria-label="AI analysis"
    >
      <header className="pane-title">
        <BrainCircuit size={16} />
        <h2>AI Analysis</h2>
        {onCollapse && (
          <Button
            variant="ghost"
            size="icon"
            title="Collapse AI analysis"
            aria-label="Collapse AI analysis"
            onClick={onCollapse}
          >
            <PanelRightClose size={15} />
          </Button>
        )}
      </header>
      <div className="analysis-body">
        {research}
        <div className="engine">
          <i />
          {scan.analysis === "Idle"
            ? "Capture & Analyze to read chart OHLC"
            : scan.analysis}
        </div>
        {(
          [
            ["Big Bar", bigbar],
            ["Liquidity Sweep", sweep],
          ] as const
        ).map(
          ([label, status]) =>
            status && (
              <details open key={label}>
                <summary>{label} · simulation</summary>
                <p role="status" style={{ padding: "8px", lineHeight: 1.6 }}>
                  {status.state === "loading" ? (
                    "Checking closed candles…"
                  ) : status.state === "failed" ? (
                    status.error
                  ) : (
                    <span title={status.filename}>{status.detail}</span>
                  )}
                </p>
              </details>
            ),
        )}
        {scalp && (
          <details open>
            <summary>Morning Scalp · simulation</summary>
            <p role="status" style={{ padding: "8px", lineHeight: 1.6 }}>
              {scalp.state === "loading"
                ? "Checking closed candles…"
                : scalp.state === "failed"
                  ? scalp.error
                  : scalp.detail}
            </p>
          </details>
        )}
        <div className="preview">
          <div className="preview-label">Screenshot preview</div>
          {frame ? (
            <>
              <img src={frame.url} alt="Last captured chart region" />
              <small>
                {frame.width} × {frame.height} ·{" "}
                {new Date(frame.time).toLocaleTimeString("en-IN")}
              </small>
            </>
          ) : (
            <div className="preview-empty">
              <ImageIcon size={22} />
              <span>No screenshot captured</span>
            </div>
          )}
        </div>
        {ohlc && (
          <details open>
            <summary>
              Last analyzed candle <ChevronDown size={14} />
            </summary>
            <dl>
              {[
                ["Open", ohlc.open],
                ["High", ohlc.high],
                ["Low", ohlc.low],
                ["Close", ohlc.close],
                ["Candle midpoint", candleMidpoint(ohlc)],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </details>
        )}
        {groups.map(([title, fields], index) => (
          <details
            key={title}
            open={
              index === 0 ||
              (title === "Important levels" && (!!dailyLevels || !!orb)) ||
              (title === "Smart Money Concepts" && !!fvg) ||
              undefined
            }
          >
            <summary>
              {title}
              <ChevronDown size={14} />
            </summary>
            {title === "Important levels" && orb && (
              <div role="status" className="preview-label">
                {orb.state === "complete" ? (
                  <span title={orb.filename}>{orb.detail}</span>
                ) : orb.state === "failed" ? (
                  orb.error
                ) : (
                  "Reading 15m opening ranges…"
                )}
              </div>
            )}
            {title === "Important levels" && dailyLevels && (
              <div
                className="preview-label"
                role={dailyLevels.state === "failed" ? "alert" : "status"}
              >
                {dailyLevels.state === "plotted"
                  ? `${dailyLevels.levels.symbol} · Session ${dailyLevels.levels.session} · Plotted`
                  : dailyLevels.state === "loading"
                    ? "Reading the previous session…"
                    : dailyLevels.error}
              </div>
            )}
            {title === "Smart Money Concepts" && fvg && (
              <div
                className="preview-label"
                role={fvg.state === "failed" ? "alert" : "status"}
              >
                {fvg.state === "loading" ? (
                  "Reading selected timeframe…"
                ) : fvg.state === "failed" ? (
                  fvg.error
                ) : (
                  <small title={fvg.filename}>{fvg.filename}</small>
                )}
              </div>
            )}
            <dl>
              {fields.map((field) => {
                const key = dailyFields[field];
                return (
                  <div key={field}>
                    <dt>{field}</dt>
                    <dd>
                      {field === "Fair Value Gap" && fvg?.state === "complete"
                        ? fvg.detail
                        : key && plotted
                          ? plotted[key].toFixed(2)
                          : "N/A"}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </details>
        ))}
      </div>
    </section>
  );
}
