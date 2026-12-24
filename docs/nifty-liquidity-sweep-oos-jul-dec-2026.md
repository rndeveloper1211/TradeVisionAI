# NIFTY 50 Liquidity Sweep — True Out-of-Sample (OOS) Validation Report (Jul–Dec 2026)

> **Frozen OOS Protocol:** Evaluated strictly on the untouched **July 1 – December 21, 2026 IST** dataset (119 regular NSE sessions), using the last 4 regular sessions of June 2026 (2026-06-24, 2026-06-25, 2026-06-29, 2026-06-30) solely for ATR(14) and initial PDH/PDL warm-up. No parameters were tuned or altered.
> - **Source:** `technovusin/nifty50-historical-data` (revision `181fa5769d0139ec134d6c30619b8b03399e7a15`), 1m bars aggregated to 5m candles (IST), pure price action (no volume).
> - **Excluded Dates Present in Archive:** `2026-11-08` (55 bars, Weekend / Special Session (Muhurat)), plus NSE holidays (2026-09-14, 2026-10-02, 2026-10-20, 2026-11-10, 2026-11-24).

---

## 1. Go / No-Go Verdict for `LS-Wick50`: **NO-GO**

| Gate Criterion | Required Threshold | Actual OOS (`LS-Wick50`) | Status |
|---|---|---:|---|
| Profit Factor | `>= 1.25` | **0.88** | **FAIL** |
| Net Expectancy | `> +2.00 pts/trade` | **-1.35 pts/trade** | **FAIL** |
| Max Drawdown | `< 150.00 pts` | **197.30 pts** | **FAIL** |

---

## 2. OOS Summary Comparison (`LS-Wick50` vs `LS-All`)

| Metric | Primary (`LS-Wick50`) | Unfiltered Control (`LS-All`) |
|---|---:|---:|
| Sessions | 119 | 119 |
| Total Trades | 59 | 114 |
| Wins / Losses | 24 / 35 | 43 / 71 |
| Win Rate | 40.68% | 37.72% |
| Gross Points | +38.50 | -80.80 |
| Trading Costs (2 pts/trade) | -118.00 | -228.00 |
| **Net Points** | **-79.50** | **-308.80** |
| Profit Factor | 0.88 | 0.79 |
| Max Drawdown (pts) | 197.30 | 362.30 |
| Avg Win (pts) | +23.65 | +27.47 |
| Avg Loss (pts) | -18.49 | -20.99 |
| Expectancy (pts/trade) | -1.35 | -2.71 |
| 5m Stop-First Conflicts | 0 | 1 |

---

## 3. Primary Candidate (`LS-Wick50`) Breakdowns

### A. Monthly Breakdown (Jul–Dec 2026)
| Month | Sessions | Trades | W / L | Win Rate | Net Points | Profit Factor | Max DD (pts) |
|---|---:|---:|---:|---:|---:|---:|---:|
| 2026-07 | 23 | 8 | 2 / 6 | 25.0% | -79.75 | 0.30 | 113.70 |
| 2026-08 | 21 | 10 | 4 / 6 | 40.0% | -6.50 | 0.91 | 51.95 |
| 2026-09 | 21 | 15 | 9 / 6 | 60.0% | +120.30 | 2.45 | 50.90 |
| 2026-10 | 20 | 9 | 5 / 4 | 55.6% | +42.50 | 1.44 | 35.55 |
| 2026-11 | 19 | 7 | 2 / 5 | 28.6% | -45.35 | 0.58 | 69.25 |
| 2026-12 | 15 | 10 | 2 / 8 | 20.0% | -110.70 | 0.37 | 156.75 |

### B. Level Breakdown (`PDH`, `PDL`, `ORH`, `ORL`)
| Level | Trades | W / L | Win Rate | Net Points | Profit Factor | Max DD (pts) | Expectancy |
|---|---:|---:|---:|---:|---:|---:|---:|
| PDH | 8 | 3 / 5 | 37.5% | -18.05 | 0.84 | 86.95 | -2.26 |
| PDL | 9 | 2 / 7 | 22.2% | -93.55 | 0.30 | 93.55 | -10.39 |
| ORH | 19 | 9 / 10 | 47.4% | +51.70 | 1.32 | 67.65 | +2.72 |
| ORL | 23 | 10 / 13 | 43.5% | -19.60 | 0.92 | 89.85 | -0.85 |

### C. Direction Breakdown (`CE` vs `PE`)
| Direction | Trades | W / L | Win Rate | Net Points | Profit Factor | Max DD (pts) | Expectancy |
|---|---:|---:|---:|---:|---:|---:|---:|
| CE | 32 | 12 / 20 | 37.5% | -113.15 | 0.70 | 170.85 | -3.54 |
| PE | 27 | 12 / 15 | 44.4% | +33.65 | 1.12 | 87.70 | +1.25 |

### D. Time-of-Day Breakdown (By Entry Trigger Bar Start IST)
| Window | Trades | W / L | Win Rate | Net Points | Profit Factor | Max DD (pts) | Expectancy |
|---|---:|---:|---:|---:|---:|---:|---:|
| Morning (09:45–11:30) | 36 | 15 / 21 | 41.7% | -58.10 | 0.86 | 122.55 | -1.61 |
| Midday (11:30–12:00) | 7 | 3 / 4 | 42.9% | +4.35 | 1.07 | 37.40 | +0.62 |
| Afternoon (12:00–14:15) | 16 | 6 / 10 | 37.5% | -25.75 | 0.85 | 77.85 | -1.61 |

---

## 4. Verification & 1-Minute Intrabar Audit

1. **Zero Lookahead Bias (Prefix Replay Check):**
   - Replayed every 5m bar in Jul 1 – Dec 21, 2026 sequentially (`8925` prefix steps for `LS-Wick50`, `8925` prefix steps for `LS-All`).
   - **Result:** **PASSED** (0 discrepancies across all 8925 bars for both variants).

2. **Independent 1-Minute Intrabar Audit:**
   - **`LS-Wick50`:**
     - 5m Stop-First Conflicts: **0**
     - SL touched on 1m bar *before* entry break trigger on entry candle: **1**
     - 5m vs 1m Outcome Mismatches: **2 / 59**
     - 1m-Audited Net Points: **-79.05** (vs 5m **-79.50**)
   - **`LS-All` (Control):**
     - 5m Stop-First Conflicts: **1**
     - SL touched on 1m bar *before* entry break trigger on entry candle: **4**
     - 5m vs 1m Outcome Mismatches: **1 / 114**
     - 1m-Audited Net Points: **-309.15** (vs 5m **-308.80**)

   **`LS-Wick50` Conflict / Edge-Case Details:**
   - Trade #17 (2026-08-25 CE ORL): 5m=SL@24126.70 (-9.55) | 1m=SL@24126.70 (-9.55) at 2026-08-25 10:45 [SL price touched on earlier 1m bar of trigger candle BEFORE break trigger]
   - Trade #11 (2026-08-13 CE ORL): 5m=TP@24346.90 (+14.05) | 1m=TP@24348.05 (+15.20) at 2026-08-13 11:32 [5m=TP@24346.90 vs 1m=TP@24348.05]
   - Trade #49 (2026-11-30 PE ORH): 5m=SL@25839.85 (-18.30) | 1m=SL@25840.55 (-19.00) at 2026-11-30 10:58 [5m=SL@25839.85 vs 1m=SL@25840.55]


   **`LS-All` Conflict / Edge-Case Details:**
   - Trade #79 (2026-10-22 PE ORH): 5m=SL@22699.65 (-18.25) | 1m=SL@22699.65 (-18.25) at 2026-10-22 13:18 [OK]
   - Trade #37 (2026-08-21 PE PDH): 5m=SL@24267.00 (-16.50) | 1m=SL@24267.00 (-16.50) at 2026-08-21 11:00 [SL price touched on earlier 1m bar of trigger candle BEFORE break trigger]
   - Trade #39 (2026-08-25 CE ORL): 5m=SL@24126.70 (-9.55) | 1m=SL@24126.70 (-9.55) at 2026-08-25 10:45 [SL price touched on earlier 1m bar of trigger candle BEFORE break trigger]
   - Trade #85 (2026-11-05 PE ORH): 5m=SL@24397.90 (-17.05) | 1m=SL@24397.90 (-17.05) at 2026-11-05 10:33 [SL price touched on earlier 1m bar of trigger candle BEFORE break trigger; Both break trigger and SL hit in same 1m bar]
   - Trade #89 (2026-11-13 PE ORH): 5m=SL@25213.85 (-27.15) | 1m=SL@25213.85 (-27.15) at 2026-11-13 10:20 [SL price touched on earlier 1m bar of trigger candle BEFORE break trigger]
   - Trade #43 (2026-08-28 PE ORH): 5m=SL@24163.10 (-20.70) | 1m=SL@24163.45 (-21.05) at 2026-08-28 10:14 [5m=SL@24163.10 vs 1m=SL@24163.45]

---

## 5. Artifacts
- Equity Curve HTML: [nifty-liquidity-sweep-oos-jul-dec-2026-equity.html](file:///e:/TradeVisionAI/docs/nifty-liquidity-sweep-oos-jul-dec-2026-equity.html)
- OOS Trade Ledger CSV: [nifty-liquidity-sweep-oos-jul-dec-2026-trades.csv](file:///e:/TradeVisionAI/docs/nifty-liquidity-sweep-oos-jul-dec-2026-trades.csv)
