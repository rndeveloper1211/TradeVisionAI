# NIFTY 50 · Fib V3 Pine Clean · Five-minute stop and exit audit

1 January – 21 December 2026 IST · 238 regular sessions · NIFTY spot points · 2 points per trade

## Exit comparison

Baseline gross was 194.68 points. Costs were 380 points, leaving **-185.33 net**. Full booking at 1R changed the same trades by 267.53 points. With positions released at 1R, the new replay produced **-37.65 net**.

The paired test changes exits on the original entries. The separate replay also recomputes open-position availability, the four-bar wait and daily limits. All tests use the original split plan to qualify entries. A standalone 1R plan with the current minimum net reward/risk of 1 would reject every entry because (risk − 2) / (risk + 2) is below 1.

| Group | Trades | W / L | Win % | T1 | T2 | SL | Net pts | PF | Max DD | Avg win | Avg loss | Pts/trade |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| All · Split | 190 | 104 / 86 | 54.7% | 104 | 45 | 85 | -185.33 | 0.933 | 630.85 | 24.88 | -32.24 | -0.98 |
| All · Full T1 paired | 190 | 105 / 85 | 55.3% | 104 | 0 | 84 | 82.20 | 1.030 | 365.70 | 27.17 | -32.60 | 0.43 |
| All · Full T1 replay | 194 | 105 / 89 | 54.1% | 104 | 0 | 88 | -37.65 | 0.987 | 427.55 | 27.17 | -32.48 | -0.19 |
| H1 · Split | 85 | 50 / 35 | 58.8% | 49 | 20 | 35 | 9.55 | 1.007 | 491.38 | 26.80 | -38.01 | 0.11 |
| H1 · Full T1 paired | 85 | 50 / 35 | 58.8% | 49 | 0 | 35 | 192.45 | 1.145 | 362.60 | 30.46 | -38.01 | 2.26 |
| H1 · Full T1 replay | 87 | 50 / 37 | 57.5% | 49 | 0 | 37 | 130.60 | 1.094 | 424.45 | 30.46 | -37.63 | 1.50 |
| H2 · Split | 105 | 54 / 51 | 51.4% | 55 | 25 | 50 | -194.88 | 0.865 | 385.50 | 23.11 | -28.29 | -1.86 |
| H2 · Full T1 paired | 105 | 55 / 50 | 52.4% | 55 | 0 | 49 | -110.25 | 0.923 | 265.90 | 24.19 | -28.81 | -1.05 |
| H2 · Full T1 replay | 107 | 55 / 52 | 51.4% | 55 | 0 | 51 | -168.25 | 0.888 | 265.90 | 24.19 | -28.82 | -1.57 |

Paired changes improved 59 trades, reduced 45 and left 86 unchanged. The new replay added 4 entries (-119.85 net) and dropped 0 original entries. Matches use entry time and setup.

## Stop diagnosis

Of 85 initial-stop exits, 84 never reached T1. Median maximum favorable excursion before the stop was **13.30 points** or **0.41R**. One R is the original entry-to-stop distance.

| Reached before SL | Confirmed | Possible incl. uncertain | Confirmed % |
| --- | ---: | ---: | ---: |
| 0.25R | 56 | 56 | 65.9% |
| 0.5R | 38 | 38 | 44.7% |
| 0.75R | 16 | 16 | 18.8% |
| 1R | 1 | 1 | 1.2% |

| Time to stop | Trades | Share of SL | Net pts |
| --- | ---: | ---: | ---: |
| First 5m bar | 8 | 9.4% | -187.05 |
| Bars 2–3 | 32 | 37.6% | -1004.60 |
| Bars 4–6 | 14 | 16.5% | -422.55 |
| Bar 7 onward | 31 | 36.5% | -1156.25 |

On 5 of 81 stops with a full 15-minute follow-up, price touched the original T1 in the next three complete candles after the exit candle. This excludes the entire stop candle and ends by 15:15. It is a retrospective diagnostic only. A wider stop would change risk and targets.

Excursion uses completed one-minute extremes and the stop minute’s open. The upper bound also allows the favorable extreme of that minute if the open did not trigger the stop. No later minute contributes. In the bar log, full OHLC can include prices after exit. Only the excursion columns are clipped to the holding period.

## Baseline by exit and session

| Group | Trades | W / L | Win % | T1 | T2 | SL | Net pts | PF | Max DD | Avg win | Avg loss | Pts/trade |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| T2 | 45 | 45 / 0 | 100.0% | 45 | 45 | 0 | 1786.13 | — | 0.00 | 39.69 | — | 39.69 |
| BE | 57 | 57 / 0 | 100.0% | 57 | 0 | 0 | 751.00 | — | 0.00 | 13.18 | — | 13.18 |
| SL | 85 | 0 / 85 | 0.0% | 1 | 0 | 85 | -2770.45 | 0.000 | 2770.45 | — | -32.59 | -32.59 |
| Time | 3 | 2 / 1 | 66.7% | 1 | 0 | 0 | 48.00 | 20.592 | 2.45 | 25.23 | -2.45 | 16.00 |

| Group | Trades | Win % | T1 | T2 | SL | H1 net | H2 net | Total net | PF | Avg risk | Full T1 paired net |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Morning | 93 | 54.8% | 50 | 20 | 42 | -209.15 | -47.68 | -256.83 | 0.846 | 35.75 | -35.90 |
| Afternoon | 97 | 54.6% | 54 | 25 | 43 | 218.70 | -147.20 | 71.50 | 1.065 | 24.45 | 118.10 |

| Group | Trades | Win % | T1 | T2 | SL | H1 net | H2 net | Total net | PF | Avg risk | Full T1 paired net |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| CE | 93 | 57.0% | 52 | 22 | 40 | -148.80 | -19.60 | -168.40 | 0.883 | 31.07 | -22.25 |
| PE | 97 | 52.6% | 52 | 23 | 45 | 158.35 | -175.28 | -16.93 | 0.987 | 28.93 | 104.45 |

| Group | Trades | Win % | T1 | T2 | SL | H1 net | H2 net | Total net | PF | Avg risk | Full T1 paired net |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Afternoon PE | 59 | 50.8% | 31 | 13 | 28 | 93.90 | -144.10 | -50.20 | 0.930 | 24.58 | 0.15 |
| Morning PE | 38 | 55.3% | 21 | 10 | 17 | 64.45 | -31.18 | 33.28 | 1.054 | 35.69 | 104.30 |
| Morning CE | 55 | 54.5% | 29 | 10 | 25 | -273.60 | -16.50 | -290.10 | 0.722 | 35.79 | -140.20 |
| Afternoon CE | 38 | 60.5% | 23 | 12 | 15 | 124.80 | -3.10 | 121.70 | 1.309 | 24.23 | 117.95 |

## Opening range levels

Levels are measured upward from ORL (0) to ORH (1). H−0.618 maps to 0.382 and L+0.618 maps to 0.618. RET 1.0 uses the actual tested edge. Only the winning setup label is counted. Other includes the OR open/close, prior-day and swing levels, and EMA signals.

| Group | Trades | Win % | T1 | T2 | SL | H1 net | H2 net | Total net | PF | Avg risk | Full T1 paired net |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| -0.618 | 1 | 100.0% | 1 | 0 | 0 | 5.18 | 0.00 | 5.18 | — | 14.35 | 12.35 |
| 0 | 13 | 61.5% | 8 | 4 | 5 | 32.88 | -22.45 | 10.43 | 1.064 | 27.42 | 24.00 |
| 0.382 | 11 | 45.5% | 5 | 2 | 6 | -36.15 | -60.93 | -97.08 | 0.523 | 28.79 | -88.40 |
| 0.500 | 10 | 80.0% | 8 | 2 | 2 | 5.68 | 66.63 | 72.30 | 1.857 | 36.28 | 182.05 |
| 0.618 | 9 | 66.7% | 6 | 2 | 3 | -75.03 | 115.55 | 40.53 | 1.351 | 34.34 | 72.25 |
| 1 | 15 | 46.7% | 7 | 5 | 8 | -68.10 | 11.48 | -56.63 | 0.830 | 36.51 | -117.15 |
| 1.618 | 1 | 100.0% | 1 | 0 | 0 | 0.00 | 17.10 | 17.10 | — | 38.20 | 36.20 |
| Other | 130 | 52.3% | 68 | 30 | 61 | 145.10 | -322.25 | -177.15 | 0.905 | 28.85 | -39.10 |

## Setup families and rejection quality

FAIL is the strategy’s reversal after a failed break. FLIP trades a level that holds after a break. REJ labels a rejection. The wick split below applies only to REJ and SWEEP. It measures the lower wick for CE and upper wick for PE on the setup candle before confirmation. The 40% split is descriptive and does not change entry eligibility.

| Group | Trades | Win % | T1 | T2 | SL | H1 net | H2 net | Total net | PF | Avg risk | Full T1 paired net |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| EMA21 | 9 | 33.3% | 3 | 1 | 5 | -48.05 | -29.93 | -77.98 | 0.407 | 22.83 | -72.25 |
| EMA9 | 28 | 50.0% | 15 | 10 | 14 | 204.43 | -127.40 | 77.03 | 1.224 | 25.72 | 31.55 |
| FAIL | 15 | 46.7% | 7 | 5 | 8 | -70.43 | 5.18 | -65.25 | 0.813 | 39.18 | -109.65 |
| FLIP | 22 | 59.1% | 13 | 3 | 9 | 30.83 | -108.23 | -77.40 | 0.733 | 26.58 | -3.55 |
| HL | 1 | 0.0% | 0 | 0 | 1 | -53.65 | 0.00 | -53.65 | 0.000 | 51.65 | -53.65 |
| KEY | 59 | 50.8% | 29 | 11 | 29 | -298.48 | 28.40 | -270.08 | 0.714 | 29.63 | -156.60 |
| LH | 11 | 63.6% | 7 | 4 | 4 | 78.18 | 62.00 | 140.18 | 2.323 | 31.22 | 125.50 |
| PRE | 9 | 66.7% | 6 | 2 | 3 | -40.80 | 70.23 | 29.43 | 1.193 | 47.48 | 115.80 |
| REJ | 17 | 70.6% | 12 | 3 | 5 | 195.93 | -120.53 | 75.40 | 1.468 | 28.98 | 156.30 |
| RET | 6 | 33.3% | 2 | 1 | 4 | -24.23 | -58.25 | -82.48 | 0.426 | 32.25 | -89.80 |
| SWEEP | 13 | 76.9% | 10 | 5 | 3 | 35.83 | 83.65 | 119.48 | 2.264 | 26.27 | 138.55 |

| Group | Trades | W / L | Win % | T1 | T2 | SL | Net pts | PF | Max DD | Avg win | Avg loss | Pts/trade |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| REJ <40% | 8 | 6 / 2 | 75.0% | 6 | 1 | 2 | -9.95 | 0.884 | 85.45 | 12.58 | -42.73 | -1.24 |
| REJ ≥40% | 9 | 6 / 3 | 66.7% | 6 | 2 | 3 | 85.35 | 2.127 | 58.43 | 26.85 | -25.25 | 9.48 |
| SWEEP <40% | 3 | 3 / 0 | 100.0% | 3 | 1 | 0 | 36.53 | — | 0.00 | 12.18 | — | 12.18 |
| SWEEP ≥40% | 10 | 7 / 3 | 70.0% | 7 | 4 | 3 | 82.95 | 1.878 | 62.58 | 25.35 | -31.50 | 8.30 |

## Monthly results

January through June form H1. H2 ends 21 December. Each row resets drawdown to zero. Net points and averages use unrounded trades. PF divides positive net points by absolute negative net points.

| Group | Trades | Win % | T1 | T2 | SL | H1 net | H2 net | Total net | PF | Avg risk | Full T1 paired net |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2026-01 | 12 | 83.3% | 10 | 6 | 2 | 233.25 | 0.00 | 233.25 | 5.451 | 26.89 | 201.90 |
| 2026-02 | 14 | 57.1% | 7 | 2 | 6 | -40.25 | 0.00 | -40.25 | 0.785 | 27.75 | -0.35 |
| 2026-03 | 14 | 64.3% | 9 | 3 | 5 | 3.98 | 0.00 | 3.98 | 1.015 | 45.95 | 103.45 |
| 2026-04 | 14 | 28.6% | 4 | 0 | 10 | -371.05 | 0.00 | -371.05 | 0.161 | 41.52 | -291.65 |
| 2026-05 | 17 | 47.1% | 8 | 4 | 9 | -24.55 | 0.00 | -24.55 | 0.914 | 31.41 | -32.65 |
| 2026-06 | 14 | 78.6% | 11 | 5 | 3 | 208.18 | 0.00 | 208.18 | 3.113 | 30.34 | 211.75 |
| 2026-07 | 21 | 57.1% | 12 | 3 | 9 | 0.00 | -93.33 | -93.33 | 0.633 | 24.17 | -6.70 |
| 2026-08 | 20 | 50.0% | 10 | 5 | 9 | 0.00 | -38.60 | -38.60 | 0.811 | 19.73 | -35.30 |
| 2026-09 | 16 | 50.0% | 8 | 3 | 8 | 0.00 | -81.58 | -81.58 | 0.584 | 21.73 | -44.45 |
| 2026-10 | 17 | 41.2% | 7 | 4 | 10 | 0.00 | -121.58 | -121.58 | 0.636 | 31.12 | -133.30 |
| 2026-11 | 21 | 61.9% | 14 | 8 | 8 | 0.00 | 261.50 | 261.50 | 2.116 | 33.98 | 234.85 |
| 2026-12 | 10 | 40.0% | 4 | 2 | 6 | 0.00 | -121.30 | -121.30 | 0.446 | 30.90 | -125.35 |

## Verification and limits

- [Pinned archive](https://github.com/technovusin/nifty50-historical-data/tree/181fa5769d0139ec134d6c30619b8b03399e7a15/1min) checked against file hashes, IST timestamps and 0.05 tick grid. Each half used 119 scored sessions plus four prior warm-up sessions. VWAP Auto received no volume.
- All 190 baseline trades matched the existing CSV across every field. Both engines matched forward-only iteration and 500 truncated replays combined, covering session closes and one pre-entry checkpoint per active month. No lookahead detected at tested cuts.
- Independently walked 13150 held one-minute bars across both replays. T1, next-bar breakeven, exit ordering and net matched. Zero unresolved stop/target conflicts. Within-bar opens through a stop occurred 2 times across both runs. Execution preserves the five-minute stop price inside the candle. No additional slippage is modeled.
- Trade and bar timestamps use IST. Exit minute denotes the start of the containing minute. Time exits use its close. The bar trace covers 552 held five-minute bars on all 85 initial-stop trades.
- Both halves have already been inspected. These results are exploratory. Small subgroups are especially uncertain. Spot points do not represent option premium returns. Live broker and TradingView parity remain unverified.

Run `node scripts/fib-v3-pine-clean-audit.mjs` from the project root. The full T1 experiment is compiled in memory and leaves the app preset unchanged.

[Original report](fib-v3-pine-clean-5m-2026.md) · [Trade audit](fib-v3-pine-clean-5m-2026-sl-audit.csv) · [Stop bar trace](fib-v3-pine-clean-5m-2026-sl-audit-bars.csv) · [Full T1 replay](fib-v3-pine-clean-5m-2026-sl-audit-full-t1.csv)

## Stop gap sensitivity

This check substitutes the first available minute open where a stop was crossed between minutes inside a five-minute candle. It holds all entries fixed. Repeated trades across replays count once in each replay.

| Replay | Trade ID | Exit minute IST | 5m net | Change | Adjusted trade net |
| --- | ---: | ---: | ---: | ---: | ---: |
| Split | 156 | 2026-10-23 12:59 | -32.05 | -0.30 | -32.35 |
| Full T1 | 158 | 2026-10-23 12:59 | -32.05 | -0.30 | -32.35 |

Adjusted total net was -185.63 for the split and -37.95 for the full T1 replay.

## In-memory ablation benchmark

Each variant starts from the same warm-up per half. Setup filters run before ranking. Full T1 retains the original split-plan entry test. One entry per session resets at noon and on each new date. Core allows SWEEP, LH, PRE and only REJ with a directional setup wick of at least 40%. Prune excludes KEY, FAIL, RET, EMA21 and HL. Combined A applies Core, one per session and no morning CE. Combined B adds the six-bar exit.

The first held bar starts at entry confirmation. Minute fills precede a time-stop at the sixth or eighth completed candle close, with 15:15 square-off taking precedence. All scores retain the original gap convention and include 2 points per trade. Average risk excludes costs. Drawdown resets per row. H2 ends on 21 December.

| Variant | Trades | W / L | Win % | Net pts | PF | Max DD | Avg risk | Pts/trade |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| All · Baseline · Split | 190 | 104 / 86 | 54.7% | -185.33 | 0.933 | 630.85 | 29.98 | -0.98 |
| All · Full T1 · Replay | 194 | 105 / 89 | 54.1% | -37.65 | 0.987 | 427.55 | 29.94 | -0.19 |
| All · Full T1 + 1 Trade/Session | 185 | 103 / 82 | 55.7% | 97.75 | 1.036 | 360.50 | 30.06 | 0.53 |
| All · Full T1 + Prune Drags | 128 | 73 / 55 | 57.0% | 307.25 | 1.186 | 243.65 | 28.60 | 2.40 |
| All · Full T1 + Core Edge Only | 72 | 43 / 29 | 59.7% | 314.30 | 1.336 | 155.65 | 30.76 | 4.37 |
| All · Full T1 + No Morning CE | 144 | 76 / 68 | 52.8% | -14.45 | 0.993 | 256.30 | 27.80 | -0.10 |
| All · Full T1 + Time-Stop 6B | 201 | 113 / 88 | 56.2% | 385.60 | 1.189 | 215.35 | 29.72 | 1.92 |
| All · Full T1 + Time-Stop 8B | 199 | 108 / 91 | 54.3% | 273.50 | 1.119 | 332.70 | 29.69 | 1.37 |
| All · Combined A | 54 | 31 / 23 | 57.4% | 181.45 | 1.263 | 146.25 | 29.26 | 3.36 |
| All · Combined B | 54 | 30 / 24 | 55.6% | 61.05 | 1.101 | 123.45 | 29.26 | 1.13 |
| H1 · Baseline · Split | 85 | 50 / 35 | 58.8% | 9.55 | 1.007 | 491.38 | 34.05 | 0.11 |
| H1 · Full T1 · Replay | 87 | 50 / 37 | 57.5% | 130.60 | 1.094 | 424.45 | 33.93 | 1.50 |
| H1 · Full T1 + 1 Trade/Session | 83 | 50 / 33 | 60.2% | 247.90 | 1.194 | 360.50 | 34.25 | 2.99 |
| H1 · Full T1 + Prune Drags | 60 | 39 / 21 | 65.0% | 474.35 | 1.664 | 236.85 | 32.32 | 7.91 |
| H1 · Full T1 + Core Edge Only | 35 | 22 / 13 | 62.9% | 254.15 | 1.515 | 155.65 | 35.97 | 7.26 |
| H1 · Full T1 + No Morning CE | 65 | 37 / 28 | 56.9% | 145.90 | 1.152 | 254.75 | 32.14 | 2.24 |
| H1 · Full T1 + Time-Stop 6B | 90 | 50 / 40 | 55.6% | 270.20 | 1.275 | 215.35 | 33.72 | 3.00 |
| H1 · Full T1 + Time-Stop 8B | 89 | 51 / 38 | 57.3% | 223.55 | 1.201 | 332.70 | 33.67 | 2.51 |
| H1 · Combined A | 25 | 15 / 10 | 60.0% | 158.15 | 1.476 | 122.90 | 33.30 | 6.33 |
| H1 · Combined B | 25 | 13 / 12 | 52.0% | 40.20 | 1.132 | 123.45 | 33.30 | 1.61 |
| H2 · Baseline · Split | 105 | 54 / 51 | 51.4% | -194.88 | 0.865 | 385.50 | 26.68 | -1.86 |
| H2 · Full T1 · Replay | 107 | 55 / 52 | 51.4% | -168.25 | 0.888 | 265.90 | 26.69 | -1.57 |
| H2 · Full T1 + 1 Trade/Session | 102 | 53 / 49 | 52.0% | -150.15 | 0.895 | 268.40 | 26.65 | -1.47 |
| H2 · Full T1 + Prune Drags | 68 | 34 / 34 | 50.0% | -167.10 | 0.821 | 243.65 | 25.32 | -2.46 |
| H2 · Full T1 + Core Edge Only | 37 | 21 / 16 | 56.8% | 60.15 | 1.136 | 151.40 | 25.84 | 1.63 |
| H2 · Full T1 + No Morning CE | 79 | 39 / 40 | 49.4% | -160.35 | 0.844 | 256.30 | 24.23 | -2.03 |
| H2 · Full T1 + Time-Stop 6B | 111 | 63 / 48 | 56.8% | 115.40 | 1.109 | 166.00 | 26.48 | 1.04 |
| H2 · Full T1 + Time-Stop 8B | 110 | 57 / 53 | 51.8% | 49.95 | 1.042 | 189.35 | 26.47 | 0.45 |
| H2 · Combined A | 29 | 16 / 13 | 55.2% | 23.30 | 1.065 | 146.25 | 25.77 | 0.80 |
| H2 · Combined B | 29 | 17 / 12 | 58.6% | 20.85 | 1.069 | 109.00 | 25.77 | 0.72 |

### Monthly breakdown

| Month | A trades | A win % | A net pts | B trades | B win % | B net pts |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 2026-01 | 3 | 66.7% | 31.35 | 3 | 66.7% | 15.35 |
| 2026-02 | 2 | 50.0% | 14.45 | 2 | 50.0% | 14.45 |
| 2026-03 | 7 | 57.1% | -9.95 | 7 | 57.1% | -27.90 |
| 2026-04 | 4 | 50.0% | 23.65 | 4 | 25.0% | -9.45 |
| 2026-05 | 4 | 75.0% | 77.40 | 4 | 75.0% | 41.75 |
| 2026-06 | 5 | 60.0% | 21.25 | 5 | 40.0% | 6.00 |
| 2026-07 | 8 | 75.0% | 94.85 | 8 | 75.0% | 94.85 |
| 2026-08 | 6 | 50.0% | -40.75 | 6 | 66.7% | 10.80 |
| 2026-09 | 4 | 25.0% | -57.05 | 4 | 50.0% | -33.10 |
| 2026-10 | 3 | 66.7% | 38.15 | 3 | 66.7% | 20.65 |
| 2026-11 | 4 | 75.0% | 63.00 | 4 | 75.0% | 36.65 |
| 2026-12 | 4 | 25.0% | -74.90 | 4 | 0.0% | -109.00 |

[Combined A ledger](fib-v3-pine-clean-5m-2026-ablation-best.csv) ranked first among the two combined runs by full-period net. These variants were designed after reviewing both halves, so this is exploratory.

Forward-only iteration matched the full runs. 2500 prefix replays matched and 35596 held minutes were independently checked across the ten variants. No unresolved stop/target ordering conflicts.
