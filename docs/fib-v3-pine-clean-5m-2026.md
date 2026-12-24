# Fib V3 Clean · NIFTY 50 on five-minute candles

January 1 to December 21, 2026 IST. The app replay uses the Pine Clean preset, including all original setup families. The 100-plan display limit does not restrict the ledger.

| Period or side | Trades | W / L | Win rate | T1 booked | T2 | Stop-first | Net pts | PF | Max DD | Pts/trade |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| H1 | 85 | 50 / 35 | 58.8% | 49 | 20 | 0 | 9.55 | 1.007 | 491.38 | 0.11 |
| H2 | 105 | 54 / 51 | 51.4% | 55 | 25 | 0 | -194.88 | 0.865 | 385.50 | -1.86 |
| Full | 190 | 104 / 86 | 54.7% | 104 | 45 | 0 | -185.33 | 0.933 | 630.85 | -0.98 |
| CE | 93 | 53 / 40 | 57.0% | 52 | 22 | 0 | -168.40 | 0.883 | 580.53 | -1.81 |
| PE | 97 | 51 / 46 | 52.6% | 52 | 23 | 0 | -16.93 | 0.987 | 228.15 | -0.17 |
| 2026-01 | 12 | 10 / 2 | 83.3% | 10 | 6 | 0 | 233.25 | 5.451 | 30.75 | 19.44 |
| 2026-02 | 14 | 8 / 6 | 57.1% | 7 | 2 | 0 | -40.25 | 0.785 | 60.40 | -2.88 |
| 2026-03 | 14 | 9 / 5 | 64.3% | 9 | 3 | 0 | 3.98 | 1.015 | 85.53 | 0.28 |
| 2026-04 | 14 | 4 / 10 | 28.6% | 4 | 0 | 0 | -371.05 | 0.161 | 374.78 | -26.50 |
| 2026-05 | 17 | 8 / 9 | 47.1% | 8 | 4 | 0 | -24.55 | 0.914 | 186.68 | -1.44 |
| 2026-06 | 14 | 11 / 3 | 78.6% | 11 | 5 | 0 | 208.18 | 3.113 | 43.10 | 14.87 |
| 2026-07 | 21 | 12 / 9 | 57.1% | 12 | 3 | 0 | -93.33 | 0.633 | 118.08 | -4.44 |
| 2026-08 | 20 | 10 / 10 | 50.0% | 10 | 5 | 0 | -38.60 | 0.811 | 69.53 | -1.93 |
| 2026-09 | 16 | 8 / 8 | 50.0% | 8 | 3 | 0 | -81.58 | 0.584 | 134.88 | -5.10 |
| 2026-10 | 17 | 7 / 10 | 41.2% | 7 | 4 | 0 | -121.58 | 0.636 | 285.50 | -7.15 |
| 2026-11 | 21 | 13 / 8 | 61.9% | 14 | 8 | 0 | 261.50 | 2.116 | 101.98 | 12.45 |
| 2026-12 | 10 | 4 / 6 | 40.0% | 4 | 2 | 0 | -121.30 | 0.446 | 148.95 | -12.13 |

## Interpretation

T1 counts partial bookings, including trades that also reach T2. A touch and stop in the same bar uses the original stop-first rule when the open does not settle their order. The one-minute archive supplies candles only. Performance is modeled in spot index points after 2 points per completed trade. Drawdown uses closed trades and resets for each row.

## Reproduction notes

- The [pinned archive](https://github.com/technovusin/nifty50-historical-data/tree/181fa5769d0139ec134d6c30619b8b03399e7a15/1min) supplied 119 regular sessions per half, each with four earlier warm-up sessions. H1 ends June 30. H2 starts July 1. VWAP Auto received no volume.
- Balanced confirmation uses the next closed bar. The opening range is 09:15–09:30. Entry bars are within 09:30–11:30 and 12:00–15:00. Square-off is 15:15. Half books at 1R and half at 2R. A favorable close after T1 activates breakeven on the next bar. Three entries and two losses per day, four-bar wait, 1.5 ATR cap.
- Full replays matched forward-only iteration and truncated replays at all 238 session closes and before the last trade of each active month. These historical dates were used in earlier research. TradingView and live broker outputs have not been independently reconciled.

[Trade ledger](fib-v3-pine-clean-5m-2026-trades.csv) · [Pine source](Fib_V3_Clean.pine)
