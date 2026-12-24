# Fib V3 Pine Clean · Validation & Stress-Test

NIFTY 50 spot, five-minute signals and one-minute execution in IST. The 2026 window covers 238 regular sessions from 1 January through 21 December. Combo 1 uses full T1, a six-bar time-stop and one trade per morning or afternoon. Combo 2 uses full T1, the same session limit, SWEEP, LH, PRE and REJ with at least 40% directional setup wick. Morning CE remains enabled in both.

## Cost and slippage stress

Costs are flat index points per completed trade. Each cost enters the original split-plan reward/risk gate, daily limits and realized P&L. Full T1 replaces the exit after eligibility. The fixed gap convention is unchanged. PF and drawdown use net closed trades in chronological order.

| Variant | Cost/trade | Trades | Win % | H1 Net | H2 Net | Total Net | PF | Max DD | Pts/trade |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline · Split | 2 | 190 | 54.7% | 9.55 | -194.88 | -185.33 | 0.933 | 630.85 | -0.98 |
| Baseline · Split | 3 | 188 | 54.3% | -75.45 | -320.13 | -395.58 | 0.862 | 798.10 | -2.10 |
| Baseline · Split | 4 | 175 | 54.3% | -159.98 | -415.85 | -575.83 | 0.798 | 936.98 | -3.29 |
| Full T1 · Replay | 2 | 194 | 54.1% | 130.60 | -168.25 | -37.65 | 0.987 | 427.55 | -0.19 |
| Full T1 · Replay | 3 | 192 | 53.6% | 43.60 | -295.30 | -251.70 | 0.916 | 571.60 | -1.31 |
| Full T1 · Replay | 4 | 179 | 53.6% | -50.10 | -363.10 | -413.20 | 0.861 | 640.60 | -2.31 |
| Combo 1 | 2 | 189 | 57.7% | 326.80 | 101.40 | 428.20 | 1.225 | 246.75 | 2.27 |
| Combo 1 | 3 | 187 | 56.1% | 242.80 | -23.65 | 219.15 | 1.110 | 257.75 | 1.17 |
| Combo 1 | 4 | 174 | 56.3% | 140.65 | -57.20 | 83.45 | 1.042 | 268.75 | 0.48 |
| Combo 2 | 2 | 72 | 59.7% | 254.15 | 60.15 | 314.30 | 1.336 | 155.65 | 4.37 |
| Combo 2 | 3 | 70 | 58.6% | 219.15 | 7.95 | 227.10 | 1.235 | 181.60 | 3.24 |
| Combo 2 | 4 | 68 | 58.8% | 203.70 | -36.80 | 166.90 | 1.171 | 204.35 | 2.45 |

## Expiry versus non-expiry

[NSE expiry rule](https://www.nseindia.com/static/products-services/equity-derivatives-nifty50) and [2026 F&O holidays](https://nsearchives.nseindia.com/content/circulars/FAOP71777.pdf) give 50 Tuesday-cycle expiries including monthly weeks. Holiday expiries shifted to 2026-03-02, 2026-03-30, 2026-04-13, 2026-10-19, 2026-11-09, 2026-11-23. Classification uses the entry date. Paired fields show the 2-point run first and the 3-point run second.

| Variant | Day Type | Trades | Win % | Net pts (2pt) | Net pts (3pt) | PF | Pts/trade |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Combo 1 | Expiry | 39 / 38 | 59.0% / 55.3% | 125.35 | 78.95 | 1.331 / 1.200 | 3.21 / 2.08 |
| Combo 1 | Non-expiry | 150 / 149 | 57.3% / 56.4% | 302.85 | 140.20 | 1.199 / 1.088 | 2.02 / 0.94 |
| Combo 2 | Expiry | 16 / 15 | 75.0% / 73.3% | 231.75 | 208.35 | 2.504 / 2.318 | 14.48 / 13.89 |
| Combo 2 | Non-expiry | 56 / 55 | 55.4% / 54.5% | 82.55 | 18.75 | 1.106 / 1.023 | 1.47 / 0.34 |

## 2025 OOS versus 2026

The [pinned archive](https://github.com/technovusin/nifty50-historical-data/tree/181fa5769d0139ec134d6c30619b8b03399e7a15/1min) provided 247 regular sessions for 1 January to 31 December 2025. The [2025 calendar](https://nsearchives.nseindia.com/content/circulars/CMTR65587.pdf) excludes the Saturday Budget and Muhurat sessions. Four regular sessions precede each half in both years, starting with 26, 27, 30 and 31 December 2024. No volume or synthetic minutes were used. This is a historical holdout against rules researched on 2026. The last four 2025 sessions previously supplied 2026 warm-up only. The periods differ in length.

| Variant | Cost/trade | Period | Trades | Win % | Net pts | PF | Max DD | Pts/trade |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline · Split | 2 | 2025 OOS | 172 | 44.2% | -172.55 | 0.925 | 556.43 | -1.00 |
| Baseline · Split | 2 | 2026 | 190 | 54.7% | -185.33 | 0.933 | 630.85 | -0.98 |
| Baseline · Split | 3 | 2025 OOS | 164 | 44.5% | -284.33 | 0.878 | 610.40 | -1.73 |
| Baseline · Split | 3 | 2026 | 188 | 54.3% | -395.58 | 0.862 | 798.10 | -2.10 |
| Full T1 · Replay | 2 | 2025 OOS | 180 | 45.0% | -347.05 | 0.856 | 658.50 | -1.93 |
| Full T1 · Replay | 2 | 2026 | 194 | 54.1% | -37.65 | 0.987 | 427.55 | -0.19 |
| Full T1 · Replay | 3 | 2025 OOS | 172 | 45.3% | -457.05 | 0.812 | 749.35 | -2.66 |
| Full T1 · Replay | 3 | 2026 | 192 | 53.6% | -251.70 | 0.916 | 571.60 | -1.31 |
| Combo 1 | 2 | 2025 OOS | 163 | 44.2% | -344.75 | 0.808 | 576.30 | -2.12 |
| Combo 1 | 2 | 2026 | 189 | 57.7% | 428.20 | 1.225 | 246.75 | 2.27 |
| Combo 1 | 3 | 2025 OOS | 156 | 44.2% | -463.00 | 0.747 | 677.40 | -2.97 |
| Combo 1 | 3 | 2026 | 187 | 56.1% | 219.15 | 1.110 | 257.75 | 1.17 |
| Combo 2 | 2 | 2025 OOS | 63 | 44.4% | -18.65 | 0.974 | 298.90 | -0.30 |
| Combo 2 | 2 | 2026 | 72 | 59.7% | 314.30 | 1.336 | 155.65 | 4.37 |
| Combo 2 | 3 | 2025 OOS | 59 | 47.5% | -28.70 | 0.959 | 310.50 | -0.49 |
| Combo 2 | 3 | 2026 | 70 | 58.6% | 227.10 | 1.235 | 181.60 | 3.24 |

## Execution checks

40 independent half-year replays matched forward-only iteration. 480 month-end and pre-entry prefixes matched. The independent tick-based audit checked 84495 held minutes over 3007 trades with zero unresolved stop/target conflicts. The 2026 reference runs at 2 points matched the original ledgers. Gross-to-net stress uses a flat cost, without an order book or option premium model.
