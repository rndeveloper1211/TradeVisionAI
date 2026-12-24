# NIFTY 50 Liquidity Sweep Reversal — Build & Backtest Report (Jan–Jun 2026)

> **Data Hygiene Compliance:** Evaluated strictly on **January 1 – June 30, 2026 IST** (119 regular NSE sessions), using late Dec 2025 sessions (2025-12-26, 2025-12-29, 2025-12-30, 2025-12-31) solely for ATR(14) and initial PDH/PDL warm-up. July–December 2026 data files were **not** loaded, inspected, or touched.

## 1. Strategy Specification (Standalone — Isolated from Fib V3)
- **Data Source:** Pinned `technovusin/nifty50-historical-data` (revision `181fa5769d0139ec134d6c30619b8b03399e7a15`), 1-minute bars aggregated to 5-minute candles (IST). Excluded weekends (including Feb 1 Sunday Budget session) and 10 NSE holidays in H1 2026. Pure price action (no volume).
- **Key Levels:** `PDH` (Previous Day High), `PDL` (Previous Day Low), `ORH` / `ORL` (09:15–09:30 IST Opening Range High/Low).
- **Entry Window:** 09:45 close to 14:15 close IST (5m bars starting 09:40 to 14:10).
- **Signal & Entry:**
  - **Bearish Sweep (PE):** 5m candle wicks above `PDH` or `ORH` (`high > level`) and closes back below (`close < level`). Entry at sweep-reclaim candle close. SL = `sweep_high + 0.05`.
  - **Bullish Sweep (CE):** 5m candle wicks below `PDL` or `ORL` (`low < level`) and closes back above (`close > level`). Entry at sweep-reclaim candle close. SL = `sweep_low - 0.05`.
  - *(Precedence if a single candle sweeps both PDH/PDL and ORH/ORL: daily level PDH/PDL takes priority. Outside bars sweeping both high and low levels simultaneously are skipped: 2 occurrences.)*
- **Risk Filter & Limits:** Skip if `SL_dist > 1.2 × ATR(14)` or `SL_dist > 30 pts` (74 setups skipped). 2 index pts flat cost per trade · 0.05 tick grid · 1 open position at a time · Max 2 trades/day · Stop trading for the day after 1 SL · Square-off at 15:15 IST.

---

## 2. Exit Model Comparison (Jan–Jun 2026)

| Metric | Exit Model 1 (Fixed 1.5R) | Exit Model 2 (Fixed 2R + BE at 1R) |
|---|---:|---:|
| Sessions | 119 | 119 |
| Total Trades | 132 | 134 |
| Wins / Losses | 42 / 90 | 33 / 101 (incl. 15 BE) |
| Win Rate | 31.82% | 24.63% |
| Gross Points | -364.50 | -245.85 |
| Trading Costs | -264.00 | -268.00 |
| **Net Points** | **-628.50** | **-513.85** |
| Profit Factor | 0.62 | 0.67 |
| Max Drawdown (pts) | 694.25 | 555.00 |
| Avg Win (pts) | +24.20 | +31.37 |
| Avg Loss (pts) | -18.28 | -15.34 |
| Expectancy (pts/trade) | -4.76 | -3.83 |
| 5m Stop-First Conflicts | 11 | 12 |

*(Entry sensitivity check — Next-candle break confirmation instead of reclaim close: Model 1 = 118 trades, +126.95 net pts, PF 1.09; Model 2 = 119 trades, +71.85 net pts, PF 1.05.)*

---

## 3. Level Breakdown (`PDH`, `PDL`, `ORH`, `ORL`)

### Exit Model 1 (Fixed 1.5R)
| Level | Trades | W / L | Win Rate | Net Points | Profit Factor | Expectancy |
|---|---:|---:|---:|---:|---:|---:|
| PDH | 14 | 4 / 10 | 28.6% | -115.40 | 0.41 | -8.24 |
| PDL | 18 | 8 / 10 | 44.4% | -39.50 | 0.82 | -2.19 |
| ORH | 52 | 18 / 34 | 34.6% | -115.55 | 0.79 | -2.22 |
| ORL | 48 | 12 / 36 | 25.0% | -358.05 | 0.48 | -7.46 |

### Exit Model 2 (Fixed 2R + BE at 1R)
| Level | Trades | W / L | Win Rate | Net Points | Profit Factor | Expectancy |
|---|---:|---:|---:|---:|---:|---:|
| PDH | 15 | 4 / 11 | 26.7% | -90.60 | 0.55 | -6.04 |
| PDL | 20 | 6 / 14 | 30.0% | -99.65 | 0.58 | -4.98 |
| ORH | 52 | 15 / 37 | 28.8% | -6.05 | 0.99 | -0.12 |
| ORL | 47 | 8 / 39 | 17.0% | -317.55 | 0.47 | -6.76 |

---

## 4. Direction Breakdown (`CE` vs `PE`)

| Model & Direction | Trades | W / L | Win Rate | Net Points | Profit Factor | Expectancy |
|---|---:|---:|---:|---:|---:|---:|
| M1 · CE | 66 | 20 / 46 | 30.3% | -397.55 | 0.56 | -6.02 |
| M1 · PE | 66 | 22 / 44 | 33.3% | -230.95 | 0.69 | -3.50 |
| M2 · CE | 67 | 14 / 53 | 20.9% | -417.20 | 0.50 | -6.23 |
| M2 · PE | 67 | 19 / 48 | 28.4% | -96.65 | 0.86 | -1.44 |

---

## 5. Monthly Breakdown (Jan–Jun 2026)

### Exit Model 1 (Fixed 1.5R)
| Month | Sessions | Trades | W / L | Win Rate | Net Points | Profit Factor |
|---|---:|---:|---:|---:|---:|---:|
| 2026-01 | 20 | 22 | 7 / 15 | 31.8% | -77.75 | 0.71 |
| 2026-02 | 20 | 22 | 7 / 15 | 31.8% | -115.80 | 0.53 |
| 2026-03 | 19 | 19 | 7 / 12 | 36.8% | -24.75 | 0.89 |
| 2026-04 | 20 | 18 | 7 / 11 | 38.9% | -52.70 | 0.77 |
| 2026-05 | 19 | 24 | 7 / 17 | 29.2% | -199.75 | 0.47 |
| 2026-06 | 21 | 27 | 7 / 20 | 25.9% | -157.75 | 0.49 |

### Exit Model 2 (Fixed 2R + BE at 1R)
| Month | Sessions | Trades | W / L | Win Rate | Net Points | Profit Factor |
|---|---:|---:|---:|---:|---:|---:|
| 2026-01 | 20 | 23 | 3 / 20 | 13.0% | -191.35 | 0.30 |
| 2026-02 | 20 | 23 | 8 / 15 | 34.8% | -2.05 | 0.99 |
| 2026-03 | 19 | 19 | 6 / 13 | 31.6% | +32.20 | 1.18 |
| 2026-04 | 20 | 18 | 4 / 14 | 22.2% | -95.20 | 0.59 |
| 2026-05 | 19 | 24 | 6 / 18 | 25.0% | -147.80 | 0.58 |
| 2026-06 | 21 | 27 | 6 / 21 | 22.2% | -109.65 | 0.63 |

---

## 6. Verification & Audits

1. **Zero Lookahead Bias (Prefix Replay Check):**
   - Replayed every 5-minute bar in Jan–Jun 2026 sequentially (`8925` prefix steps for Model 1, `8925` prefix steps for Model 2) and asserted exact deep equality of all entries, stops, targets, and exits against the full-window run.
   - **Result:** **PASSED** (0 discrepancies across all 8925 bars).

2. **Independent 1-Minute Bar Audit:**
   - Replayed 1-minute candles for every trade in Model 1 and Model 2 to verify intrabar SL/TP ordering and resolve any 5m Stop-First conflicts.
   - **Model 1:** 11 5m stop-first conflicts; 1m audit matched 5m outcomes on 127/132 trades.
   - **Model 2:** 12 5m stop-first conflicts; 1m audit matched 5m outcomes on 130/134 trades.

   **5m Stop-First Conflict Details:**
   - M1_15R #3 (2026-01-05 CE ORL): 5m=SL @ 26285.45, 1m=SL @ 26285.45 (2026-01-05 10:06)
   - M1_15R #8 (2026-01-12 PE ORH): 5m=SL @ 25702.85, 1m=TP @ 25689.45 (2026-01-12 12:36)
   - M1_15R #11 (2026-01-16 PE ORH): 5m=SL @ 25743.95, 1m=SL @ 25743.95 (2026-01-16 09:51)
   - M1_15R #14 (2026-01-21 CE PDL): 5m=SL @ 25168, 1m=TP @ 25191.9 (2026-01-21 09:57)
   - M1_15R #15 (2026-01-22 PE ORH): 5m=SL @ 25407.35, 1m=SL @ 25407.35 (2026-01-22 10:01)
   - M1_15R #74 (2026-04-17 PE ORH): 5m=SL @ 24238.6, 1m=SL (1m tie->SL) @ 24238.6 (2026-04-17 10:02)
   - M1_15R #108 (2026-06-03 CE ORL): 5m=SL @ 23255.2, 1m=TP @ 23289.6 (2026-06-03 09:53)
   - M1_15R #119 (2026-06-15 CE ORL): 5m=SL @ 23933.2, 1m=SL @ 23933.2 (2026-06-15 12:11)
   - M1_15R #121 (2026-06-16 PE ORH): 5m=SL @ 23941.95, 1m=SL @ 23941.95 (2026-06-16 10:01)
   - M1_15R #126 (2026-06-22 PE ORH): 5m=SL @ 24144.1, 1m=SL @ 24144.1 (2026-06-22 10:01)
   - M1_15R #127 (2026-06-23 PE ORH): 5m=SL @ 24099.85, 1m=TP @ 24084.85 (2026-06-23 11:02)
   - M2_2R_BE #9 (2026-01-12 PE ORH): 5m=SL @ 25702.85, 1m=TP @ 25686.8 (2026-01-12 12:36)
   - M2_2R_BE #12 (2026-01-16 PE ORH): 5m=SL @ 25743.95, 1m=SL @ 25743.95 (2026-01-16 09:51)
   - M2_2R_BE #15 (2026-01-21 CE PDL): 5m=SL @ 25168, 1m=TP @ 25196.65 (2026-01-21 09:57)
   - M2_2R_BE #16 (2026-01-22 PE ORH): 5m=SL @ 25407.35, 1m=SL @ 25407.35 (2026-01-22 10:01)
   - M2_2R_BE #51 (2026-03-05 PE ORH): 5m=SL @ 24654, 1m=SL (1m tie->SL) @ 24654 (2026-03-05 10:46)
   - M2_2R_BE #69 (2026-04-06 CE ORL): 5m=BE @ 22614.95, 1m=TP @ 22672.95 (2026-04-06 10:17)
   - M2_2R_BE #72 (2026-04-09 CE ORL): 5m=BE @ 23824.05, 1m=BE @ 23824.05 (2026-04-09 10:16)
   - M2_2R_BE #76 (2026-04-17 PE ORH): 5m=SL @ 24238.6, 1m=SL (1m tie->SL) @ 24238.6 (2026-04-17 10:02)
   - M2_2R_BE #110 (2026-06-03 CE ORL): 5m=SL @ 23255.2, 1m=TP @ 23296.45 (2026-06-03 09:53)
   - M2_2R_BE #121 (2026-06-15 CE ORL): 5m=SL @ 23933.2, 1m=SL @ 23933.2 (2026-06-15 12:11)
   - M2_2R_BE #123 (2026-06-16 PE ORH): 5m=SL @ 23941.95, 1m=SL @ 23941.95 (2026-06-16 10:01)
   - M2_2R_BE #128 (2026-06-22 PE ORH): 5m=SL @ 24144.1, 1m=SL @ 24144.1 (2026-06-22 10:01)

3. **Artifacts:**
   - Equity Curve: `docs/nifty-liquidity-sweep-equity.html`
   - Trade Ledger: `docs/nifty-liquidity-sweep-trades.csv`
