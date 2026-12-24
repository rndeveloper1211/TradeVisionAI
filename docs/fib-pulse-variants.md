# FibPulse Pro 9/21 on NIFTY 50 · 5-minute replay

## What changed across years

The 2026 screen ranked **OPEN + EMA PE only** first. At 2 points per trade, this version earned 1446.11 points in 2026 through 21 December. Its 2025 result fell from 72.48 to -207.52 points when cost rose from 2 to 4.

Disabling FIB CE improved net points and lowered drawdown versus the original in each of the three samples at 2 points per trade. At 4 points per trade, **0 of 36 combinations** stayed positive in every year. The desktop profile remains unchanged.

[All 36 combinations by year](./fib-pulse-variants-results.csv) · [Monthly comparisons](./fib-pulse-variants-monthly.csv) · [PE-only trades](./fib-pulse-variants-pe.csv) · [Trades without FIB CE](./fib-pulse-variants-no-fib-ce.csv)

These simulations measure spot-index moves. CE means an upward move and PE a downward move. Option premium, lot sizes and rupee returns are outside the simulation.

## One rule change at a time

| Rules | 2024 net | 2025 net | 2026 net | 2026 trades | 2026 wins % | 2026 PF | 2026 max DD |
| :-- | --: | --: | --: | --: | --: | --: | --: |
| Original | 1630.90 | 242.46 | 587.06 | 290 | 52.1% | 1.10 | 1132.20 |
| OPEN + EMA PE only | 458.70 | 72.48 | 1446.11 | 139 | 59.0% | 1.58 | 508.76 |
| No FIB CE | 1748.41 | 439.22 | 839.67 | 276 | 53.3% | 1.15 | 907.05 |
| All · 15m EMA20 | 1284.04 | 198.37 | 170.91 | 274 | 51.1% | 1.03 | 1146.60 |
| All · Full T1 | 744.94 | 98.54 | 87.28 | 311 | 51.8% | 1.01 | 1281.77 |
| All · SL ≤ 40 | -368.83 | -374.81 | -24.98 | 190 | 51.1% | 0.99 | 498.59 |
| All · SL ≤ 50 | -175.23 | -581.66 | 812.09 | 231 | 55.4% | 1.24 | 555.10 |

The default total cost is 2 points per completed trade. The 2026 replay includes 238 regular sessions. It reproduces the setup, confirmation time and net result for every row of the [original 290 trades](./fib-pulse-nifty-5m-2026-trades.csv). The PE-only replay re-evaluates the full signal sequence. Removing a trade can free a position or change the cooldown.

## Cost and dependence on large wins

| Rules | Year | Trades | Net at 2 | Net at 4 | Net at 6 | DD at 2 | Net excluding best 3 at 2 |
| :-- | --: | --: | --: | --: | --: | --: | --: |
| Original | 2024 | 292 | 1630.90 | 1046.90 | 462.90 | 330.54 | 1153.86 |
| Original | 2025 | 315 | 242.46 | -387.54 | -1017.54 | 726.66 | -167.48 |
| Original | 2026 | 290 | 587.06 | 7.06 | -572.94 | 1132.20 | 29.01 |
| OPEN + EMA PE only | 2024 | 124 | 458.70 | 210.70 | -37.30 | 298.15 | 81.18 |
| OPEN + EMA PE only | 2025 | 140 | 72.48 | -207.52 | -487.52 | 442.91 | -292.41 |
| OPEN + EMA PE only | 2026 | 139 | 1446.11 | 1168.11 | 890.11 | 508.76 | 888.30 |
| No FIB CE | 2024 | 277 | 1748.41 | 1194.41 | 640.41 | 304.59 | 1271.37 |
| No FIB CE | 2025 | 300 | 439.22 | -160.78 | -760.78 | 612.83 | 29.28 |
| No FIB CE | 2026 | 276 | 839.67 | 287.67 | -264.33 | 907.05 | 281.61 |

The last column removes each year's three largest winning trades from its existing ledger without generating replacement entries. It measures how concentrated the profits were. Changing the assumed cost leaves the entry rules unchanged.

## All scored dates in order at 2 points per trade

| Rules | Trades | Win % | Net pts | Pts/trade | PF | Max DD | Losing streak |
| :-- | --: | --: | --: | --: | --: | --: | --: |
| Original | 897 | 51.7% | 2460.43 | 2.74 | 1.14 | 1492.51 | 7 |
| OPEN + EMA PE only | 403 | 54.3% | 1977.30 | 4.91 | 1.25 | 508.76 | 7 |
| No FIB CE | 853 | 52.8% | 3027.30 | 3.55 | 1.18 | 1063.60 | 7 |
| All · 15m EMA20 | 841 | 51.4% | 1653.32 | 1.97 | 1.10 | 1507.94 | 9 |
| All · Full T1 | 970 | 51.4% | 930.76 | 0.96 | 1.05 | 1705.38 | 7 |
| All · SL ≤ 40 | 622 | 49.0% | -768.62 | -1.24 | 0.91 | 1460.68 | 8 |
| All · SL ≤ 50 | 749 | 50.7% | 55.21 | 0.07 | 1.00 | 1233.78 | 8 |

Drawdown is the largest peak-to-trough drop in cumulative closed-trade points. The combined table carries those points across years. Annual rows reset the peak each January. Profit factor divides positive net points by absolute negative net points. Rounded values are shown after aggregation.

## 2026 selection at 4 points per trade

| Rules | Jan–Jun | Jul–21 Dec | Net | Max DD | Net / DD |
| :-- | --: | --: | --: | --: | --: |
| OPEN + EMA PE only | 512.63 | 655.48 | 1168.11 | 616.76 | 1.89 |
| OPEN + EMA PE only · Full T1 | 266.26 | 514.89 | 781.15 | 599.85 | 1.30 |
| OPEN + EMA PE only · 15m EMA20 | 284.16 | 404.71 | 688.88 | 543.64 | 1.27 |
| OPEN + EMA PE only · SL ≤ 50 · 15m EMA20 | 353.95 | 58.87 | 412.82 | 356.02 | 1.16 |
| OPEN + EMA PE only · SL ≤ 50 · Full T1 · 15m EMA20 | 255.70 | 27.98 | 283.68 | 282.08 | 1.01 |
| OPEN + EMA PE only · Full T1 · 15m EMA20 | 19.23 | 358.57 | 377.81 | 513.54 | 0.74 |
| All · SL ≤ 50 | 68.51 | 281.58 | 350.09 | 724.02 | 0.48 |
| All · SL ≤ 50 · Full T1 | 14.71 | 233.58 | 248.29 | 520.52 | 0.48 |
| No FIB CE · SL ≤ 50 | 129.23 | 201.39 | 330.62 | 694.90 | 0.48 |
| No FIB CE · SL ≤ 50 · Full T1 | 26.10 | 158.26 | 184.36 | 505.16 | 0.36 |

The screen required at least 60 trades in 2026 and positive net points in each half at 4 points per trade. 10 combinations qualified. The ranking uses 2026 net divided by maximum drawdown at that cost. The script ranks the cases before evaluating earlier years. The earlier years provide retrospective checks. These comparisons do not establish future performance.

## Rules and data

- The 36 cases cross three setup selections, three stop limits, two exit plans and two trend settings. The first table isolates each change. Each replay starts fresh and uses the app engine with the original daily limits and cooldown.
- All includes every setup. No FIB CE removes the bullish morning breakout before setup selection. An independently qualifying EMA CE can still trigger. OPEN + EMA PE only allows bearish opening-drive and EMA entries.
- A 40 or 50 point cap rejects entries whose original stop exceeds the limit at confirmation. It leaves accepted stops in place. The uncapped version still uses the original ATR limit.
- The baseline books half at 1R and moves the remaining stop to entry for a 2R target. Full T1 closes both halves at 1R. A stop takes precedence over targets within the same candle.
- The 15m EMA20 filter requires the confirming 5m close above the last completed 15m EMA20 for CE and below it for PE. A 15m close at confirmation is included. No unfinished 15m candle contributes.
- The project archive provides 1-minute NIFTY 50 OHLC. The loader checks file hashes, minute order and completeness. Each regular session uses 375 minutes aggregated into 75 candles from 09:15 IST. The simulation uses 5m bars to decide fills. Ledger setup and exit times are bar opens. Entry timestamps are confirmation closes.
- 2024 uses 241 scored sessions from 2024-01-05 through 2024-12-31. The first four regular sessions initialize indicators because the archive has no 2023 warm-up. The 2025 and 2026 samples use four prior December sessions for initialization and score 247 and 238 sessions respectively. Weekend and special dates excluded from the earlier files were 2024-01-20, 2024-03-02, 2024-05-18, 2024-11-01, 2025-02-01, 2025-10-21. The 2026 sample excludes 1 February and 8 November and ends on 21 December.
- Reproduce from the project root with `node scripts/fib-pulse-variants.mjs`. The command uses the pinned archive in `.tools/fib-v3-oos-source` and the original trade CSV. Pass `--screen` for the 2026 ranking only.
