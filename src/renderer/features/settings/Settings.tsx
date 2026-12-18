import { useState, type ReactNode } from "react";
import { FolderOpen, History as HistoryIcon, Save, Trash2 } from "lucide-react";
import { Button } from "../../components/ui/button";
import { intervals, strategies } from "../../../shared/constants/catalog";
import type { Settings as Model } from "../../../shared/schemas/settings";
import type { Frame, HistoryItem, State } from "../../../shared/schemas/ipc";
import type { Send } from "../../services/desktop";
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="settings-card">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
export function Num({
  value,
  onChange,
  min = 1,
  max,
  step = 1,
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <input
      type="number"
      value={Number.isFinite(value) ? value : ""}
      onChange={(e) => onChange(e.target.valueAsNumber)}
      min={min}
      max={max}
      step={step}
      required
    />
  );
}
export function Tick({
  label,
  checked,
  change,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  change?: (x: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="tick">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => change?.(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}
export function Settings({
  state,
  send,
  scannerOnly,
  goToBrowser,
}: {
  state: State;
  send: Send;
  scannerOnly: boolean;
  goToBrowser: () => void;
}) {
  const [draft, set] = useState(state.settings),
    [history, setHistory] = useState<HistoryItem[]>([]),
    [saved, setSaved] = useState(false),
    [historyFrame, setHistoryFrame] = useState<Frame | null>(null);
  const [busy, setBusy] = useState(false);
  const cfg = draft.scanner;
  const change = (patch: Partial<Model["scanner"]>) => {
    setSaved(false);
    set((x) => ({ ...x, scanner: { ...x.scanner, ...patch } }));
  };
  const changeDraft = (patch: Partial<Model>) => {
    setSaved(false);
    set((x) => ({ ...x, ...patch }));
  };
  const listing = async (remove = false) => {
    const r = await send({ type: remove ? "deleteHistory" : "history" });
    if (r.ok && r.history) {
      setHistory(r.history);
      setHistoryFrame(null);
    }
  };
  const save = async () => {
    setBusy(true);
    try {
      const r = await send({ type: "settings", settings: draft });
      setSaved(r.ok);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">PREFERENCES</div>
          <h1>{scannerOnly ? "Capture and Scanning Settings" : "Settings"}</h1>
        </div>
        <Button variant="primary" disabled={busy} onClick={() => void save()}>
          <Save size={15} />
          {saved ? "Saved" : "Save settings"}
        </Button>
      </div>
      {state.error && (
        <p className="notice error" role="alert">
          {state.error}
        </p>
      )}
      <div className="settings-grid">
        {!scannerOnly && (
          <Section title="Application and browser">
            <Field label="Theme">
              <select
                value={draft.theme}
                onChange={(e) =>
                  changeDraft({ theme: e.target.value as Model["theme"] })
                }
              >
                <option value="dark">Dark</option>
                <option value="light">Light</option>
              </select>
            </Field>
            <Field label="New-tab home page">
              <input
                placeholder="Optional HTTPS address"
                value={draft.browser.home}
                onChange={(e) =>
                  changeDraft({
                    browser: { ...draft.browser, home: e.target.value },
                  })
                }
              />
            </Field>
            <Field label="Default zoom">
              <Num
                value={draft.browser.zoom}
                min={0.5}
                max={2}
                step={0.05}
                onChange={(zoom) =>
                  changeDraft({
                    browser: { ...draft.browser, zoom, zoomConfigured: true },
                  })
                }
              />
            </Field>
            <div className="inline">
              <Button onClick={() => void send({ type: "logout" })}>
                Sign out of current site
              </Button>
              <Button
                variant="danger"
                onClick={() => void send({ type: "clearData" })}
              >
                Clear browsing data
              </Button>
            </div>
          </Section>
        )}
        <Section title="Capture settings">
          <Field label="Capture mode">
            <select
              value={cfg.mode}
              onChange={(e) =>
                change({ mode: e.target.value as typeof cfg.mode })
              }
            >
              <option value="smart">Smart Auto Mode</option>
              <option value="fixed">Fixed Interval Mode</option>
              <option value="manual">Manual Mode</option>
            </select>
          </Field>
          <Field label="Preset interval">
            <select
              value={intervals.find((x) => x === cfg.interval) ?? 0}
              onChange={(e) => {
                if (Number(e.target.value))
                  change({ interval: Number(e.target.value) });
              }}
            >
              <option value={0}>Custom</option>
              {intervals.map((x) => (
                <option key={x} value={x}>
                  {x} seconds
                </option>
              ))}
            </select>
          </Field>
          <Field label="Custom interval (1–3600 seconds)">
            <Num
              value={cfg.interval}
              max={3600}
              onChange={(interval) => change({ interval })}
            />
          </Field>
          <div className="notice">
            {state.region
              ? `Selected region · ${state.region.width} × ${state.region.height}`
              : "Select a region in the Trading Browser. The selector accepts custom coordinates."}
          </div>
          <Tick
            label="Offer approval for full-tab capture"
            checked={cfg.allowFullTab}
            change={(allowFullTab) => change({ allowFullTab })}
          />
          <div className="inline">
            <Button onClick={goToBrowser}>Open Trading Browser</Button>
            <Button
              disabled={!state.region}
              onClick={() => void send({ type: "clearRegion" })}
            >
              Clear Region
            </Button>
          </div>
        </Section>
        <Section title="Analysis frequency">
          <Field label="Request analysis">
            <select
              value={cfg.analysis}
              onChange={(e) =>
                change({ analysis: e.target.value as typeof cfg.analysis })
              }
            >
              <option value="every">Every screenshot</option>
              <option value="meaningful">Meaningful chart changes</option>
              <option disabled value="close">
                Candle close (unavailable)
              </option>
              <option value="manual">Manual analysis only</option>
            </select>
          </Field>
          <p>Analysis Engine Not Connected</p>
        </Section>
        <Section title="Performance">
          <Tick
            label="Skip duplicate screenshots"
            checked={cfg.skipDuplicates}
            change={(skipDuplicates) => change({ skipDuplicates })}
          />
          <Field label="Image similarity threshold">
            <Num
              value={cfg.similarity}
              min={0.8}
              max={1}
              step={0.001}
              onChange={(similarity) => change({ similarity })}
            />
          </Field>
          <Field label="Maximum output width (pixels)">
            <Num
              value={cfg.width}
              min={320}
              max={3840}
              onChange={(width) => change({ width })}
            />
          </Field>
          <Field label="JPEG quality (%)">
            <Num
              value={cfg.quality}
              min={10}
              max={100}
              onChange={(quality) => change({ quality })}
            />
          </Field>
          <p>
            One capture and one analysis operation at a time. Stale frames are
            discarded.
          </p>
        </Section>
        <Section title="Trading session">
          <Tick
            label="Restrict automatic scanning to session hours"
            checked={cfg.session.enabled}
            change={(enabled) =>
              change({ session: { ...cfg.session, enabled } })
            }
          />
          {(["start", "stop"] as const).map((key) => (
            <Field
              key={key}
              label={key === "start" ? "Start time" : "Stop time"}
            >
              <input
                type="time"
                value={cfg.session[key]}
                onChange={(e) =>
                  change({ session: { ...cfg.session, [key]: e.target.value } })
                }
              />
            </Field>
          ))}
          <p>Asia/Kolkata (IST). Start the scanner after opening the app.</p>
        </Section>
        <Section title="Screenshot storage">
          <Tick
            label="Save screenshots locally"
            checked={cfg.storage.enabled}
            change={(enabled) =>
              change({ storage: { ...cfg.storage, enabled } })
            }
          />
          <p className="path">
            {cfg.storage.directory || "Application screenshot directory"}
          </p>
          <Button
            onClick={async () => {
              const r = await send({ type: "chooseDir" });
              if (r.ok && r.directory)
                change({ storage: { ...cfg.storage, directory: r.directory } });
            }}
          >
            <FolderOpen size={15} /> Choose directory
          </Button>
          <Field label="Retention (days)">
            <Num
              value={cfg.storage.retention}
              max={365}
              onChange={(retention) =>
                change({ storage: { ...cfg.storage, retention } })
              }
            />
          </Field>
          <Field label="Maximum storage (MB)">
            <Num
              value={cfg.storage.limitMB}
              max={4096}
              onChange={(limitMB) =>
                change({ storage: { ...cfg.storage, limitMB } })
              }
            />
          </Field>
          <div className="inline">
            <Button onClick={() => void listing()}>
              <HistoryIcon size={15} /> Screenshot history
            </Button>
            <Button variant="danger" onClick={() => void listing(true)}>
              <Trash2 size={15} /> Delete saved screenshots
            </Button>
          </div>
          {!!history.length && (
            <ul className="history">
              {history.map((item) => (
                <li key={item.name}>
                  <Button
                    size="small"
                    onClick={async () => {
                      const r = await send({
                        type: "historyItem",
                        name: item.name,
                      });
                      if (r.ok && r.frame) setHistoryFrame(r.frame);
                    }}
                  >
                    {new Date(item.modified).toLocaleString("en-IN")} ·{" "}
                    {Math.ceil(item.bytes / 1024)} KB
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {historyFrame && (
            <img
              className="history-preview"
              src={historyFrame.url}
              alt="Saved chart screenshot"
            />
          )}
        </Section>
        <Section title="Notifications">
          <Tick
            label="Sound alerts"
            checked={cfg.alerts.sound}
            change={(sound) => change({ alerts: { ...cfg.alerts, sound } })}
          />
          <Tick
            label="Desktop notifications"
            checked={cfg.alerts.desktop}
            change={(desktop) => change({ alerts: { ...cfg.alerts, desktop } })}
          />
          <Field label="Notification sound">
            <select
              value={cfg.alerts.tone}
              onChange={(e) =>
                change({
                  alerts: {
                    ...cfg.alerts,
                    tone: e.target.value as typeof cfg.alerts.tone,
                  },
                })
              }
            >
              <option value="system">System</option>
              <option value="soft">Soft</option>
              <option value="bright">Bright</option>
            </select>
          </Field>
        </Section>
        <Section title="Keyboard shortcuts">
          {Object.entries({
            toggle: "Start, pause or resume",
            capture: "Capture Now",
            both: "Capture and Analyze",
            stop: "Stop scanner",
          }).map(([key, label]) => {
            const binding = key as keyof Model["shortcuts"];
            return (
              <Field key={key} label={label}>
                <select
                  value={draft.shortcuts[binding]}
                  onChange={(e) =>
                    changeDraft({
                      shortcuts: {
                        ...draft.shortcuts,
                        [binding]: e.target.value,
                      },
                    })
                  }
                >
                  {Array.from({ length: 12 }, (_, i) => `F${i + 1}`).map(
                    (key) => (
                      <option key={key}>{key}</option>
                    ),
                  )}
                </select>
              </Field>
            );
          })}
          <p>Shortcuts apply when the desktop controls have focus.</p>
        </Section>
      </div>
    </div>
  );
}
export function Strategies({ state, send }: { state: State; send: Send }) {
  const [draft, set] = useState(state.settings),
    [message, setMessage] = useState(""),
    [raw, setRaw] = useState<Record<string, string>>({});
  const trade = draft.trading;
  const update = (patch: Partial<Model["trading"]>) =>
    set((x) => ({ ...x, trading: { ...x.trading, ...patch } }));
  const save = async () => {
    const updated = { ...draft.strategies };
    try {
      for (const strategy of strategies) {
        if (raw[strategy] !== undefined)
          updated[strategy] = {
            ...updated[strategy],
            parameters: JSON.parse(raw[strategy]),
          };
      }
    } catch {
      setMessage("Strategy parameters must be valid JSON.");
      return;
    }
    const result = await send({
      type: "settings",
      settings: { ...draft, strategies: updated },
    });
    setMessage(result.ok ? "Saved" : result.error);
  };
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">CONFIGURATION</div>
          <h1>Strategies</h1>
        </div>
        <Button variant="primary" onClick={() => void save()}>
          <Save size={15} /> Save strategies
        </Button>
      </div>
      <p className="notice" role="status">
        {message || "Use Live All in Trading Browser for the TradeOne chart tools, including S/R & Zones. Registry settings below do not start live scans."}
      </p>
      <div className="settings-grid">
        <Section title="Trading configuration">
          <Field label="Instrument">
            <input
              value={trade.instrument}
              onChange={(e) => update({ instrument: e.target.value })}
            />
          </Field>
          {(
            [
              ["primary", "Primary timeframe (minutes)"],
              ["higher", "Higher timeframe (minutes)"],
              ["target", "Target (Nifty index points)"],
              ["stop", "Stop loss (Nifty index points)"],
              ["capital", "Virtual capital (INR)"],
            ] as const
          ).map(([key, label]) => (
            <Field key={key} label={label}>
              <Num
                value={trade[key]}
                step={1}
                onChange={(value) => update({ [key]: value })}
              />
            </Field>
          ))}
          <Field label="Confirmation timeframes (minutes, comma-separated)">
            <input
              defaultValue={trade.confirmation.join(", ")}
              onChange={(e) =>
                update({ confirmation: e.target.value.split(",").map(Number) })
              }
            />
          </Field>
          <p>
            Session {draft.scanner.session.start}–{draft.scanner.session.stop}{" "}
            IST. Targets and stops refer to the Nifty index. Option premium uses
            a separate price scale.
          </p>
        </Section>
        <Section title="Strategy registry">
          {strategies.map((name) => (
            <details key={name}>
              <summary>
                {name}
                <span>
                  {draft.strategies[name].enabled ? "Enabled" : "Disabled"}
                </span>
              </summary>
              <Tick
                label="Enable strategy"
                checked={draft.strategies[name].enabled}
                change={(enabled) =>
                  set((x) => ({
                    ...x,
                    strategies: {
                      ...x.strategies,
                      [name]: { ...x.strategies[name], enabled },
                    },
                  }))
                }
              />
              <Field label="Parameters (JSON object)">
                <textarea
                  value={
                    raw[name] ??
                    JSON.stringify(draft.strategies[name].parameters)
                  }
                  onChange={(e) =>
                    setRaw((x) => ({ ...x, [name]: e.target.value }))
                  }
                />
              </Field>
            </details>
          ))}
        </Section>
      </div>
    </div>
  );
}
