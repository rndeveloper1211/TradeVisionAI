# Fib V3 Pine Clean · Combo 2 · 15m EMA trend filters

NIFTY 50 spot points after costs. The 2025 historical holdout covers January through December. The 2026 sample ends on 21 December. Each half starts with four warm-up sessions. Each exit and filter runs independently with the same Combo 2 entry rules, session limits and one-minute execution.

Three consecutive five-minute candles form a 15-minute candle. EMAs start at the first completed close of each warm-up and carry across regular sessions. At confirmation, EMA20 compares the five-minute entry close with the latest completed 15-minute EMA20. EMA9/21 compares the two completed EMAs. CE requires strictly above and PE strictly below. A candle closing exactly at confirmation is included.

| Exit | Filter | Cost/trade | Period | Trades | Win % | Net pts | PF | Max DD | Pts/trade |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Split | No Filter | 2 | 2025 OOS | 63 | 44.4% | 52.05 | 1.072 | 247.53 | 0.83 |
| Split | 15m EMA20 | 2 | 2025 OOS | 62 | 45.2% | 74.40 | 1.107 | 228.28 | 1.20 |
| Split | 15m EMA9/21 | 2 | 2025 OOS | 52 | 44.2% | -32.78 | 0.944 | 156.88 | -0.63 |
| Full T1 | No Filter | 2 | 2025 OOS | 63 | 44.4% | -18.65 | 0.974 | 298.90 | -0.30 |
| Full T1 | 15m EMA20 | 2 | 2025 OOS | 62 | 45.2% | 3.70 | 1.005 | 280.05 | 0.06 |
| Full T1 | 15m EMA9/21 | 2 | 2025 OOS | 52 | 44.2% | -17.70 | 0.970 | 194.75 | -0.34 |
| Split | No Filter | 3 | 2025 OOS | 59 | 47.5% | 42.00 | 1.060 | 259.13 | 0.71 |
| Split | 15m EMA20 | 3 | 2025 OOS | 58 | 48.3% | 65.35 | 1.096 | 238.88 | 1.13 |
| Split | 15m EMA9/21 | 3 | 2025 OOS | 48 | 47.9% | -31.83 | 0.943 | 165.88 | -0.66 |
| Full T1 | No Filter | 3 | 2025 OOS | 59 | 47.5% | -28.70 | 0.959 | 310.50 | -0.49 |
| Full T1 | 15m EMA20 | 3 | 2025 OOS | 58 | 48.3% | -5.35 | 0.992 | 290.25 | -0.09 |
| Full T1 | 15m EMA9/21 | 3 | 2025 OOS | 48 | 47.9% | -16.75 | 0.970 | 201.65 | -0.35 |
| Split | No Filter | 2 | 2026 | 72 | 59.7% | 113.85 | 1.122 | 196.15 | 1.58 |
| Split | 15m EMA20 | 2 | 2026 | 69 | 62.3% | 196.60 | 1.230 | 196.15 | 2.85 |
| Split | 15m EMA9/21 | 2 | 2026 | 58 | 63.8% | 152.95 | 1.218 | 163.63 | 2.64 |
| Full T1 | No Filter | 2 | 2026 | 72 | 59.7% | 314.30 | 1.336 | 155.65 | 4.37 |
| Full T1 | 15m EMA20 | 2 | 2026 | 69 | 62.3% | 397.05 | 1.465 | 155.65 | 5.75 |
| Full T1 | 15m EMA9/21 | 2 | 2026 | 58 | 63.8% | 383.30 | 1.545 | 155.65 | 6.61 |
| Split | No Filter | 3 | 2026 | 70 | 58.6% | 26.45 | 1.027 | 238.10 | 0.38 |
| Split | 15m EMA20 | 3 | 2026 | 67 | 61.2% | 112.20 | 1.128 | 206.15 | 1.67 |
| Split | 15m EMA9/21 | 3 | 2026 | 56 | 62.5% | 79.55 | 1.110 | 191.43 | 1.42 |
| Full T1 | No Filter | 3 | 2026 | 70 | 58.6% | 227.10 | 1.235 | 181.60 | 3.24 |
| Full T1 | 15m EMA20 | 3 | 2026 | 67 | 61.2% | 312.85 | 1.356 | 181.60 | 4.67 |
| Full T1 | 15m EMA9/21 | 3 | 2026 | 56 | 62.5% | 310.10 | 1.428 | 159.10 | 5.54 |

All 992 truncated replay checks matched. EMA availability and values matched an independent one-minute reference at 37575 five-minute closes including warm-up. Forward-only iteration matched all runs. The execution audit verified 48803 held minutes with no unresolved stop/target ordering.

[Original exit comparison](fib-v3-pine-clean-5m-2026-combo2-exits.md) · [Data and validation](fib-v3-pine-clean-5m-2026-validation.md)
