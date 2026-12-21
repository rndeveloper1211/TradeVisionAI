import {
  Activity,
  ArrowUpRight,
  BrainCircuit,
  CandlestickChart,
  Clock3,
  Globe2,
  History,
  Layers3,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Wallet,
  Workflow,
  Zap,
} from "lucide-react";
import { Button } from "../../components/ui/button";
import {
  dailyRoutineSteps,
  getSessionPhase,
} from "../../../shared/research/daily-playbook";
import type { State } from "../../../shared/schemas/ipc";
import { ist, modes } from "../browser/Workspace";

type TargetPage =
  | "Trading Browser"
  | "IND Chart"
  | "Index Scanner"
  | "Chart Scanner"
  | "AI Analysis"
  | "Strategies"
  | "Option Chain"
  | "Paper Trading"
  | "Backtesting";

export function LandingPage({
  state,
  clock,
  onNavigate,
}: {
  state: State;
  clock: number;
  onNavigate: (page: TargetPage) => void;
}) {
  const nowSec = Math.floor(clock / 1000);
  const phase = getSessionPhase(nowSec);
  const activeRoutineIdx =
    phase.id === "opening"
      ? 0
      : phase.id === "prime"
        ? 1
        : phase.id === "lunch"
          ? 2
          : phase.id === "afternoon"
            ? 3
            : -1;

  const quickActions: {
    title: string;
    desc: string;
    badge: string;
    page: TargetPage;
    Icon: typeof Globe2;
    tone: "teal" | "indigo" | "emerald" | "amber";
  }[] = [
    {
      title: "Live Chart + ORB Pro",
      desc: "Open INDmoney Flash / Angel One with 15m ORB Pro, Big Bar + 9/15 EMA, Playbook & max chart view.",
      badge: "Primary",
      page: "Trading Browser",
      Icon: Globe2,
      tone: "teal",
    },
    {
      title: "IND Chart (Native)",
      desc: "Fast native candle chart with instant overlays, signals & zero browser overhead.",
      badge: "Fast",
      page: "IND Chart",
      Icon: Activity,
      tone: "indigo",
    },
    {
      title: "Index Scanner",
      desc: "Connect INDstocks REST API & scan NIFTY / BANKNIFTY / FINNIFTY setups in real time.",
      badge: "Live API",
      page: "Index Scanner",
      Icon: CandlestickChart,
      tone: "emerald",
    },
    {
      title: "Option Chain & Paper",
      desc: "Inspect ATM/ITM/OTM strikes, Greeks & test CE/PE paper executions safely.",
      badge: "Paper",
      page: "Option Chain",
      Icon: Layers3,
      tone: "amber",
    },
    {
      title: "AI Analysis & Scanner",
      desc: "Review captured chart frames, daily levels, ORB, FVG, Sweep & Big Bar signals.",
      badge: "Local AI",
      page: "AI Analysis",
      Icon: BrainCircuit,
      tone: "indigo",
    },
    {
      title: "Strategies & Backtest",
      desc: "Compare 15m ORB Only vs Big Bar Only, month-wise P&L calendar & Max Drawdown.",
      badge: "Research",
      page: "Backtesting",
      Icon: History,
      tone: "teal",
    },
  ];

  return (
    <div className="landing-page">
      <section className="landing-hero">
        <div className="landing-hero-glow" aria-hidden="true" />
        <div className="landing-hero-content">
          <div className="landing-badges">
            <span className="landing-ai-pill">
              <Sparkles size={12} /> TradeVision AI Workstation
            </span>
            <span className={`landing-phase-pill phase-${phase.action}`}>
              <i /> {phase.label} · {phase.window}
            </span>
          </div>
          <h1>
            Precision Intraday Intelligence.
            <span>Built for Maximum Chart Clarity.</span>
          </h1>
          <p className="landing-subtitle">
            {phase.headline} — {phase.detail}
          </p>
          <div className="landing-cta-row">
            <Button
              variant="primary"
              className="landing-cta-primary"
              onClick={() => onNavigate("Trading Browser")}
            >
              <Zap size={15} /> Open Live Chart <ArrowUpRight size={15} />
            </Button>
            <Button
              className="landing-cta-secondary"
              onClick={() => onNavigate("IND Chart")}
            >
              <Activity size={15} /> Fast IND Chart
            </Button>
            <Button
              className="landing-cta-secondary"
              onClick={() => onNavigate("Backtesting")}
            >
              <Workflow size={15} /> Backtest &amp; Compare
            </Button>
          </div>
        </div>

        <div className="landing-hero-side">
          <div className="landing-clock-card">
            <div className="landing-clock-head">
              <Clock3 size={14} />
              <span>IST Market Clock</span>
            </div>
            <strong>{ist(clock)}</strong>
            <small>
              <ShieldCheck size={12} /> Local-first · Paper &amp; research only
            </small>
          </div>
          <div className="landing-mini-stats">
            <div>
              <span>Mode</span>
              <b>{modes[state.settings.scanner.mode]}</b>
            </div>
            <div>
              <span>Captured</span>
              <b>{state.scan.total}</b>
            </div>
            <div>
              <span>Skipped</span>
              <b>{state.scan.skipped}</b>
            </div>
            <div>
              <span>Region</span>
              <b>{state.region ? "Approved" : "Pending"}</b>
            </div>
          </div>
        </div>
      </section>

      <section className="landing-section">
        <div className="landing-section-head">
          <h2>Quick Launch</h2>
          <span>Choose a module to enter immediately</span>
        </div>
        <div className="landing-cards-grid">
          {quickActions.map(({ title, desc, badge, page, Icon, tone }) => (
            <button
              key={title}
              type="button"
              className={`landing-card tone-${tone}`}
              onClick={() => onNavigate(page)}
            >
              <div className="landing-card-top">
                <div className="landing-card-icon">
                  <Icon size={18} />
                </div>
                <span className="landing-card-badge">{badge}</span>
              </div>
              <strong>{title}</strong>
              <p>{desc}</p>
              <span className="landing-card-link">
                Launch <ArrowUpRight size={13} />
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="landing-section">
        <div className="landing-section-head">
          <h2>Daily Execution Routine (IST)</h2>
          <span>Active window highlighted automatically</span>
        </div>
        <div className="landing-routine-strip">
          {dailyRoutineSteps.map((step, idx) => (
            <div
              key={step.window}
              className={
                idx === activeRoutineIdx
                  ? "landing-routine-item active"
                  : "landing-routine-item"
              }
            >
              <span className="landing-routine-time">{step.window}</span>
              <b>{step.title}</b>
              <small>{step.detail}</small>
            </div>
          ))}
        </div>
      </section>

      <section className="landing-footer-strip">
        <button
          type="button"
          className="landing-chip"
          onClick={() => onNavigate("Chart Scanner")}
        >
          <ScanLine size={13} /> Configure Chart Scanner
        </button>
        <button
          type="button"
          className="landing-chip"
          onClick={() => onNavigate("Strategies")}
        >
          <Workflow size={13} /> Strategy Controls
        </button>
        <button
          type="button"
          className="landing-chip"
          onClick={() => onNavigate("Paper Trading")}
        >
          <Wallet size={13} /> Paper Trading Desk
        </button>
      </section>
    </div>
  );
}
