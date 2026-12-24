# FibPulse CE Reversal · NIFTY 50, 5m

Select **FibPulse · CE Reversal (paper) · 5m** in the Fib menu. The original 9/21 profile keeps its settings. [Pine version](./FibPulse_CE_Reversal.pine) · [Paper profile trades](./fib-pulse-reversal-trades.csv)

The default reversal profile removes FIB CE and leaves FIB PE, OPEN and EMA setups available. The comparison below isolates the effect of removing FIB CE before adding reversal entries. Each row uses a fresh replay, so changed positions and cooldowns can affect subsequent signals.

| Rules | Period | Trades | Win rate | Net at 2 pts | Net at 4 pts | PF at 2 pts | Max DD at 2 pts | REV trades | REV net at 2 pts |
|:--|:--|--:|--:|--:|--:|--:|--:|--:|--:|
| Original | 2024 | 292 | 52.1% | 1630.90 | 1046.90 | 1.31 | 330.54 | 0 | 0.00 |
| Original | 2025 | 315 | 51.1% | 242.46 | -387.54 | 1.04 | 726.66 | 0 | 0.00 |
| Original | 2026 | 290 | 52.1% | 587.06 | 7.06 | 1.10 | 1132.20 | 0 | 0.00 |
| Original | Combined | 897 | 51.7% | 2460.43 | 666.43 | 1.14 | 1492.51 | 0 | 0.00 |
| No FIB CE | 2024 | 277 | 53.1% | 1748.41 | 1194.41 | 1.35 | 304.59 | 0 | 0.00 |
| No FIB CE | 2025 | 300 | 52.0% | 439.22 | -160.78 | 1.08 | 612.83 | 0 | 0.00 |
| No FIB CE | 2026 | 276 | 53.3% | 839.67 | 287.67 | 1.15 | 907.05 | 0 | 0.00 |
| No FIB CE | Combined | 853 | 52.8% | 3027.30 | 1321.30 | 1.18 | 1063.60 | 0 | 0.00 |
| Reversal | 2024 | 277 | 53.1% | 1748.41 | 1194.41 | 1.35 | 304.59 | 0 | 0.00 |
| Reversal | 2025 | 304 | 52.3% | 473.69 | -134.31 | 1.08 | 592.18 | 4 | 34.48 |
| Reversal | 2026 | 278 | 53.2% | 843.52 | 287.52 | 1.15 | 903.20 | 2 | 3.85 |
| Reversal | Combined | 859 | 52.9% | 3065.62 | 1347.62 | 1.19 | 1055.60 | 6 | 38.33 |
| Reversal + early entry | 2024 | 279 | 52.7% | 1693.81 | 1135.81 | 1.33 | 304.59 | 2 | -54.60 |
| Reversal + early entry | 2025 | 309 | 52.4% | 499.49 | -118.51 | 1.08 | 576.65 | 9 | 60.28 |
| Reversal + early entry | 2026 | 281 | 53.0% | 815.90 | 253.90 | 1.14 | 930.82 | 5 | -23.77 |
| Reversal + early entry | Combined | 869 | 52.7% | 3009.21 | 1271.21 | 1.18 | 1083.21 | 16 | -18.09 |

Most of the difference from the original comes from removing FIB CE. Few trades meet the reversal criteria. The early-entry setting allows a qualifying reversal on the PE stop bar or the next three bars. It is off by default.

## How the signal works

1. The most recent trade must have stopped out on its initial PE stop in this session within 12 bars. A T1 breakeven exit does not qualify.
2. A green recovery closes above EMA21 while EMA9 is still at or below EMA21. The watch status is informational.
3. The next 5m close must break the recovery high and the previous PE stop, with EMA9 crossing above EMA21. The green body must cover at least 60% of the range and close in the top quarter. The configured body minimum, RSI ceiling of 68, EMA21 distance, daily limit and stop cap still apply.
4. Entry uses the confirmation close. The stop goes one tick below the confirmation low with at least 0.6 ATR risk. The default exit books half at 1R and moves the stop to entry, with the balance targeting 2R.

## Scope and limitations

These are historical NIFTY spot points, with total costs per closed trade of 2 or 4 points. Drawdown uses cumulative closed-trade points. The archive, exclusions and warm-up match the [earlier comparison](./fib-pulse-variants.md). The sample covers 5 Jan 2024 through 21 Dec 2026. These years have already been examined during development. The 23 December example motivated the rule and is outside these totals. The study does not model option premiums or submit orders.

Reproduce with `node scripts/fib-pulse-reversal.mjs` from the repository root using the local minute archive.
