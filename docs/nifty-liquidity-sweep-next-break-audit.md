# NIFTY 50 Liquidity Sweep — Next-Candle Break Confirmation Audit (Jan–Jun 2026)

> **Strict Data Hygiene:** Evaluated strictly on **January 1 – June 30, 2026 IST** (119 regular NSE sessions, warmed up on late Dec 2025: 2025-12-26, 2025-12-29, 2025-12-30, 2025-12-31). July–December 2026 data files were **not** loaded, inspected, or touched.

---

## 1. Exact Audited Rule Set (No Tuning Applied)
- **Universe:** `technovusin/nifty50-historical-data` (revision `181fa5769d0139ec134d6c30619b8b03399e7a15`), 1m bars aggregated to 5m candles (IST), regular NSE sessions only (excludes weekends including Feb 1 Sunday Budget session, and 10 NSE holidays). Pure price action (no volume).
- **Signal (Bar *k*):** 5m candle in `09:45–14:15` close IST (`09:40–14:10` bar start) wicks beyond `PDH` / `PDL` / `ORH` / `ORL` and closes back inside (`close < level` for PE, `close > level` for CE). Priority on simultaneous sweep: `PDH/PDL` over `ORH/ORL`; outside bars sweeping both directions simultaneously are skipped.
- **Entry Fill & Placement (Bar *k + 1*):** Evaluated only on the immediately following 5m candle (bar *k + 1*, start time `<= 14:10` IST).
  - **Bearish (PE):** Triggers if `bar[k+1].low < sweepBar.low` (i.e. breaches `sweepLow - 0.05`).
    - **Entry Fill:** `min(bar[k+1].open, roundTick(sweepLow - 0.05))` (1 gap-open fills, 62 stop-trigger fills).
    - **Initial SL:** `roundTick(sweepHigh + 0.05)`.
  - **Bullish (CE):** Triggers if `bar[k+1].high > sweepBar.high` (i.e. breaches `sweepHigh + 0.05`).
    - **Entry Fill:** `max(bar[k+1].open, roundTick(sweepHigh + 0.05))` (1 gap-open fills, 54 stop-trigger fills).
    - **Initial SL:** `roundTick(sweepLow - 0.05)`.
- **Risk & Execution Limits:** Skip if `SL_dist > 1.2 × ATR(14)` or `SL_dist > 30 pts` · 0.05 tick grid · 2 index pts flat cost per trade · 1 open position · Max 2 trades/day · Stop trading for the day after 1 SL · Exit Model 1: Fixed `1.5R` target or initial SL or `15:15` IST square-off.

---

## 2. Overall Summary (Jan–Jun 2026)

| Metric | Value |
|---|---:|
| Regular NSE Sessions | 119 |
| Total Trades | 118 |
| Wins / Losses | 55 / 63 |
| Win Rate | 46.61% |
| Gross Points | +362.95 |
| Trading Costs (2 pts/trade) | -236.00 |
| **Net Points** | **+126.95** |
| Profit Factor | 1.09 |
| Max Drawdown (pts) | 307.30 |
| Avg Win (pts) | +29.35 |
| Avg Loss (pts) | -23.61 |
| Expectancy (pts/trade) | +1.08 |
| 5m Stop-First Conflicts | 1 |

**Exit Reason Split:** TP: 55 trades (+1614.30 pts) · SL: 63 trades (-1487.35 pts) · EOD: 0 trades (+0.00 pts)

---

## 3. Level Breakdown (`PDH`, `PDL`, `ORH`, `ORL`)

| Level | Trades | W / L | Win Rate | Net Points | Profit Factor | Max DD (pts) | Expectancy |
|---|---:|---:|---:|---:|---:|---:|---:|
| PDH | 15 | 8 / 7 | 53.3% | +49.05 | 1.29 | 74.00 | +3.27 |
| PDL | 12 | 4 / 8 | 33.3% | -77.50 | 0.62 | 132.75 | -6.46 |
| ORH | 48 | 22 / 26 | 45.8% | +0.00 | 1.00 | 217.50 | +0.00 |
| ORL | 43 | 21 / 22 | 48.8% | +155.40 | 1.32 | 139.45 | +3.61 |

---

## 4. Direction Breakdown (`CE` vs `PE`)

| Direction | Trades | W / L | Win Rate | Net Points | Profit Factor | Max DD (pts) | Expectancy |
|---|---:|---:|---:|---:|---:|---:|---:|
| CE | 55 | 25 / 30 | 45.5% | +77.90 | 1.11 | 154.35 | +1.42 |
| PE | 63 | 30 / 33 | 47.6% | +49.05 | 1.06 | 243.15 | +0.78 |

---

## 5. Time-of-Day Breakdown (By Entry Trigger Bar Time IST)

| Window | Trades | W / L | Win Rate | Net Points | Profit Factor | Max DD (pts) | Expectancy |
|---|---:|---:|---:|---:|---:|---:|---:|
| Morning (09:45–11:30) | 80 | 37 / 43 | 46.3% | +89.50 | 1.09 | 296.95 | +1.12 |
| Midday (11:30–12:00) | 14 | 8 / 6 | 57.1% | +102.05 | 1.68 | 49.35 | +7.29 |
| Afternoon (12:00–14:15) | 24 | 10 / 14 | 41.7% | -64.60 | 0.80 | 206.00 | -2.69 |

*(Note: Midday `11:30–12:00` is separated explicitly so the requested `09:45–11:30` Morning and `12:00–14:15` Afternoon windows remain exact without silently dropping or misattributing the 14 trades in 11:30–12:00.)*

---

## 6. Monthly Breakdown (Jan–Jun 2026)

| Month | Sessions | Trades | W / L | Win Rate | Net Points | Profit Factor | Max DD (pts) |
|---|---:|---:|---:|---:|---:|---:|---:|
| 2026-01 | 20 | 22 | 12 / 10 | 54.5% | +109.00 | 1.45 | 80.60 |
| 2026-02 | 20 | 21 | 11 / 10 | 52.4% | +49.35 | 1.21 | 121.05 |
| 2026-03 | 19 | 14 | 7 / 7 | 50.0% | +82.85 | 1.49 | 48.70 |
| 2026-04 | 20 | 15 | 6 / 9 | 40.0% | -20.15 | 0.91 | 87.80 |
| 2026-05 | 19 | 23 | 12 / 11 | 52.2% | +35.95 | 1.13 | 145.85 |
| 2026-06 | 21 | 23 | 7 / 16 | 30.4% | -130.05 | 0.61 | 161.45 |

---

## 7. Diagnostic Bucket Check (Read-Only)

### A. Sweep Wick Ratio (% of Sweep Candle Range)
*(Bearish wick = `(high - max(open, close)) / (high - low)`; Bullish wick = `(min(open, close) - low) / (high - low)`)*

| Sweep Wick Ratio | Trades | W / L | Win Rate | Net Points | Profit Factor | Max DD (pts) | Expectancy |
|---|---:|---:|---:|---:|---:|---:|---:|
| < 30% | 54 | 23 / 31 | 42.6% | -20.35 | 0.97 | 178.00 | -0.38 |
| 30%–50% | 28 | 12 / 16 | 42.9% | -28.65 | 0.93 | 149.10 | -1.02 |
| > 50% | 36 | 20 / 16 | 55.6% | +175.95 | 1.46 | 69.65 | +4.89 |

### B. Initial SL Size Bucket
| SL Distance | Trades | W / L | Win Rate | Net Points | Profit Factor | Max DD (pts) | Expectancy |
|---|---:|---:|---:|---:|---:|---:|---:|
| < 12 pts | 7 | 4 / 3 | 57.1% | +18.00 | 1.48 | 37.50 | +2.57 |
| 12–20 pts | 39 | 17 / 22 | 43.6% | -22.20 | 0.95 | 113.30 | -0.57 |
| 20–30 pts | 72 | 34 / 38 | 47.2% | +131.15 | 1.13 | 232.15 | +1.82 |

---

## 8. Verification & 1-Minute Intrabar Audit

1. **Zero Lookahead Bias (Prefix Replay Check):**
   - Replayed every 5-minute bar sequentially across Jan–Jun 2026 (`8925` prefix steps) and asserted exact deep equality of all entries, stops, targets, and exits against the full-window run.
   - **Result:** **PASSED** (0 discrepancies across all 8925 bars).

2. **Independent 1-Minute Intrabar Audit (Entry Trigger Bar + Exit Bar):**
   - **5m Stop-First Conflicts:** 1 conflict(s) across 118 trades:
     - Trade #107 (2026-06-16 PE ORH): 5m=SL @ 23941.95 | 1m=SL @ 23941.95 (2026-06-16 10:02) [SL price touched in earlier 1m bar of trigger candle BEFORE break trigger; Both break trigger and SL hit in same 1m bar]
   - **Same-Bar (Entry Trigger Bar) Ordering Audit:**
     - Trades closing on the same 5m bar as entry trigger: **35**
     - Cases where SL price was touched on an earlier 1m bar *before* the entry break trigger fired on the 5m trigger bar: **3**
     - Cases where both break trigger and SL occurred inside the same 1m bar: **3**
     - Cases where both break trigger and TP occurred inside the same 1m bar: **1**
     - **Total 5m vs 1m Outcome Mismatches:** **1 / 118** (1m-audited net points = **+126.70** vs 5m net points = **+126.95**).

   **1m vs 5m Audit Differences:**
   - Trade #31 (2026-02-09 CE ORL): 5m=TP @ 25852.80 (+35.60) → 1m=TP @ 25852.55 (+35.35) at 2026-02-09 10:46 — 5m=TP@25852.80 vs 1m=TP@25852.55

   **SL-Before-Trigger on Entry Candle Details (Important Execution Note):**
   - Trade #16 (2026-01-22 PE ORH): SL price touched in earlier 1m bar of trigger candle BEFORE break trigger; 5m=SL (-30.20), 1m=SL (-30.20)
   - Trade #64 (2026-04-10 PE PDH): SL price touched in earlier 1m bar of trigger candle BEFORE break trigger; 5m=SL (-19.60), 1m=SL (-19.60)
   - Trade #107 (2026-06-16 PE ORH): SL price touched in earlier 1m bar of trigger candle BEFORE break trigger; Both break trigger and SL hit in same 1m bar; 5m=SL (-12.80), 1m=SL (-12.80)

3. **Artifact:**
   - Trade Ledger CSV: [nifty-liquidity-sweep-next-break-trades.csv](file:///e:/TradeVisionAI/docs/nifty-liquidity-sweep-next-break-trades.csv)
