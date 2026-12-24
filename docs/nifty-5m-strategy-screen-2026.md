# NIFTY 50 · Five-minute strategy screen

January 1 – December 21, 2026 IST · 238 regular sessions · 17,850 five-minute bars · [Trade ledger](nifty-5m-strategy-screen-2026-trades.csv) · [Previous 15-minute report](nifty-15m-strategy-screen-2026.md)

**NO-GO for all three strategies.** S2 ranked first by net points with -6.65 after costs and 69 targets from 156 trades. Its average was -0.04 points per trade. The one-minute order audit ranked S2 first.

## Why the sweep result changed

S2 took 78 trades in each half. Target hits fell from 39 to 30. Average net wins fell from 34.72 to 28.58 points. In H2 it lost 102.55 points before costs and 258.55 after costs. March alone contributed +331.65 points, more than the entire H1 gain.

Across both halves, S2 earned 305.35 gross points against 312.00 in costs. Minute sequencing changed three stops into targets and added 133.40 points. The audited result was +126.75 overall, split between +366.40 in H1 and −239.65 in H2. Its audited drawdown was 513.45 points.

## Results by half and full period

H1 covers January 1 – June 30. H2 covers July 1 – December 21. Full combines the scored trades in chronological order. The 15-minute opening range stays fixed. Signals, EMA and ATR all use five-minute candles.

| Strategy | Window | Trades | W / L | Win rate | Gross | Cost | Net | PF | Max DD | Avg win | Avg loss | Exp. | TP / SL / EOD |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| S1 | H1 | 110 | 45 / 65 | 40.9% | +278.25 | 220.00 | +58.25 | 1.032 | 326.25 | 41.66 | 27.94 | +0.53 | 45 / 65 / 0 |
| S1 | H2 | 114 | 45 / 69 | 39.5% | -20.35 | 228.00 | -248.35 | 0.850 | 320.50 | 31.30 | 24.01 | -2.18 | 45 / 69 / 0 |
| S1 | Full | 224 | 90 / 134 | 40.2% | +257.90 | 448.00 | -190.10 | 0.945 | 499.40 | 36.48 | 25.92 | -0.85 | 90 / 134 / 0 |
| S2 | H1 | 78 | 39 / 39 | 50.0% | +407.90 | 156.00 | +251.90 | 1.229 | 299.00 | 34.72 | 28.26 | +3.23 | 39 / 39 / 0 |
| S2 | H2 | 78 | 30 / 48 | 38.5% | -102.55 | 156.00 | -258.55 | 0.768 | 288.65 | 28.58 | 23.25 | -3.31 | 30 / 48 / 0 |
| S2 | Full | 156 | 69 / 87 | 44.2% | +305.35 | 312.00 | -6.65 | 0.997 | 532.35 | 32.05 | 25.49 | -0.04 | 69 / 87 / 0 |
| S3 | H1 | 52 | 17 / 35 | 32.7% | -149.00 | 104.00 | -253.00 | 0.693 | 341.10 | 33.55 | 23.53 | -4.87 | 17 / 35 / 0 |
| S3 | H2 | 66 | 23 / 43 | 34.8% | +50.40 | 132.00 | -81.60 | 0.884 | 278.00 | 27.00 | 16.34 | -1.24 | 23 / 43 / 0 |
| S3 | Full | 118 | 40 / 78 | 33.9% | -98.60 | 236.00 | -334.60 | 0.781 | 430.60 | 29.79 | 19.57 | -2.84 | 40 / 78 / 0 |

Amounts are simulated NIFTY spot index points. Gross is before the flat 2-point cost per completed trade. Wins, losses, PF, average win, absolute average loss and expectancy use net outcomes. Drawdown follows cumulative closed trades from zero and carries across halves for Full. TP, SL and EOD are target, stop and square-off counts. Win rate and target rate can differ when a time exit wins or a small target fails to cover costs.

## Pass criteria

Both halves independently need PF ≥ 1.25, net expectancy > 2 points per trade, max drawdown < 180 points and at least 25 trades. Thresholds use unrounded results. Each strategy runs alone. The 2R sensitivity stays outside the ranking.

| Strategy | H1 failed gates | H2 failed gates | Verdict |
| --- | ---: | ---: | ---: |
| S1 | PF, expectancy, DD | PF, expectancy, DD | NO-GO |
| S2 | PF, DD | PF, expectancy, DD | NO-GO |
| S3 | PF, expectancy, DD | PF, expectancy, DD | NO-GO |

Strategies passing both halves after the one-minute order audit — **None**.

## Target consistency and cost

| Strategy | Half | Trades | Gross/trade | Net/trade | TP rate | 1m TP rate | SL in first bar | All SL | Positive months |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| S1 | H1 | 110 | +2.53 | +0.53 | 40.9% | 40.9% | 20 | 65 | 4 |
| S1 | H2 | 114 | -0.18 | -2.18 | 39.5% | 41.2% | 26 | 69 | 2 |
| S1 | Full | 224 | +1.15 | -0.85 | 40.2% | 41.1% | 46 | 134 | 6 |
| S2 | H1 | 78 | +5.23 | +3.23 | 50.0% | 52.6% | 11 | 39 | 3 |
| S2 | H2 | 78 | -1.31 | -3.31 | 38.5% | 39.7% | 13 | 48 | 2 |
| S2 | Full | 156 | +1.96 | -0.04 | 44.2% | 46.2% | 24 | 87 | 5 |
| S3 | H1 | 52 | -2.87 | -4.87 | 32.7% | 32.7% | 5 | 35 | 3 |
| S3 | H2 | 66 | +0.76 | -1.24 | 34.8% | 34.8% | 18 | 43 | 2 |
| S3 | Full | 118 | -0.84 | -2.84 | 33.9% | 33.9% | 23 | 78 | 5 |

TP rate uses all trades. First-bar stops include the trigger candle for S2 and the next candle after the entry close for S1 and S3. Positive months use the conservative five-minute fills.

## Matched five-minute and 15-minute results

| Strategy | Window | 5m trades | 15m trades | 5m TP rate | 15m TP rate | 5m net | 15m net | 5m minus 15m | 5m audit | 15m audit |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| S1 | H1 | 110 | 103 | 40.9% | 29.1% | +58.25 | -646.40 | +704.65 | +58.25 | -555.10 |
| S1 | H2 | 114 | 107 | 39.5% | 47.7% | -248.35 | +520.85 | -769.20 | -220.75 | +603.05 |
| S1 | Full | 224 | 210 | 40.2% | 38.6% | -190.10 | -125.55 | -64.55 | -162.50 | +47.95 |
| S2 | H1 | 78 | 38 | 50.0% | 39.5% | +251.90 | -208.85 | +460.75 | +366.40 | -208.85 |
| S2 | H2 | 78 | 45 | 38.5% | 37.8% | -258.55 | -224.00 | -34.55 | -239.65 | -148.00 |
| S2 | Full | 156 | 83 | 44.2% | 38.6% | -6.65 | -432.85 | +426.20 | +126.75 | -356.85 |
| S3 | H1 | 52 | 11 | 32.7% | 36.4% | -253.00 | -44.35 | -208.65 | -253.00 | -44.35 |
| S3 | H2 | 66 | 16 | 34.8% | 43.8% | -81.60 | +85.75 | -167.35 | -81.60 | +85.75 |
| S3 | Full | 118 | 27 | 33.9% | 40.7% | -334.60 | +41.40 | -376.00 | -334.60 | +41.40 |

Each comparison uses identical regular dates, opening range, 2-point cost and daily entry limit. Changing bar length also changes the elapsed time spanned by the indicators, sweep trigger and pullback. The 15-minute values come from the previously frozen results.

## Monthly results · S2 at 1.5R

| Month | Sessions | Trades | W / L | Win rate | Net | PF | Max DD | Exp. | TP / SL / EOD |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2026-01 | 20 | 15 | 7 / 8 | 46.7% | -17.60 | 0.928 | 108.30 | -1.17 | 7 / 8 / 0 |
| 2026-02 | 20 | 14 | 8 / 6 | 57.1% | +64.20 | 1.336 | 56.30 | +4.59 | 8 / 6 / 0 |
| 2026-03 | 19 | 9 | 8 / 1 | 88.9% | +331.65 | 9.011 | 41.40 | +36.85 | 8 / 1 / 0 |
| 2026-04 | 20 | 7 | 2 / 5 | 28.6% | -65.60 | 0.476 | 67.00 | -9.37 | 2 / 5 / 0 |
| 2026-05 | 19 | 16 | 10 / 6 | 62.5% | +193.90 | 2.332 | 47.05 | +12.12 | 10 / 6 / 0 |
| 2026-06 | 21 | 17 | 4 / 13 | 23.5% | -254.65 | 0.284 | 299.00 | -14.98 | 4 / 13 / 0 |
| 2026-07 | 23 | 13 | 4 / 9 | 30.8% | -59.40 | 0.638 | 121.20 | -4.57 | 4 / 9 / 0 |
| 2026-08 | 21 | 15 | 5 / 10 | 33.3% | -93.15 | 0.428 | 93.15 | -6.21 | 5 / 10 / 0 |
| 2026-09 | 21 | 15 | 8 / 7 | 53.3% | +28.30 | 1.185 | 81.00 | +1.89 | 8 / 7 / 0 |
| 2026-10 | 20 | 12 | 4 / 8 | 33.3% | -100.70 | 0.577 | 126.95 | -8.39 | 4 / 8 / 0 |
| 2026-11 | 19 | 10 | 4 / 6 | 40.0% | +16.75 | 1.097 | 81.80 | +1.68 | 4 / 6 / 0 |
| 2026-12 | 15 | 13 | 5 / 8 | 38.5% | -50.35 | 0.776 | 112.25 | -3.87 | 5 / 8 / 0 |

Drawdown resets per month. December ends on December 21.

## S2 by swept level

| Half | Sweep level | Trades | W / L | Win rate | Net | PF | Max DD | 1m net |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| H1 | PDH | 7 | 4 / 3 | 57.1% | +39.80 | 1.491 | 81.05 | +83.80 |
| H1 | PDL | 10 | 5 / 5 | 50.0% | +81.95 | 1.563 | 61.30 | +81.95 |
| H1 | ORH | 34 | 15 / 19 | 44.1% | +4.40 | 1.008 | 188.40 | +74.90 |
| H1 | ORL | 27 | 15 / 12 | 55.6% | +125.75 | 1.369 | 112.10 | +125.75 |
| H2 | PDH | 8 | 2 / 6 | 25.0% | -95.40 | 0.416 | 163.45 | -95.40 |
| H2 | PDL | 12 | 4 / 8 | 33.3% | -58.00 | 0.689 | 88.20 | -58.00 |
| H2 | ORH | 26 | 12 / 14 | 46.2% | +58.30 | 1.193 | 95.55 | +58.30 |
| H2 | ORL | 32 | 12 / 20 | 37.5% | -163.45 | 0.648 | 181.70 | -144.55 |

ORL reversals moved from +125.75 points in H1 to −163.45 in H2. Of the four groups, only ORH was positive in both halves. These are descriptive groups from the same replay. No level filtering was applied.

### Stop level touched before the order triggered

| Entry minute IST | Level | 5m exit | 1m exit | 1m exit minute IST | 5m net | 1m net | Change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2026-01-22 10:02 | ORH | SL | TP | 2026-01-22 10:20 | -30.20 | 40.30 | +70.50 |
| 2026-04-10 10:04 | PDH | SL | TP | 2026-04-10 10:05 | -19.60 | 24.40 | +44.00 |
| 2026-06-05 09:37 | PDH | SL | SL | 2026-06-05 10:03 | -30.05 | -30.05 | 0.00 |
| 2026-08-25 10:43 | ORL | SL | TP | 2026-08-25 10:47 | -9.55 | 9.35 | +18.90 |

All four cases touched the stop level before a confirmed entry minute. Three subsequently reached target. June 5 hit the stop again after entry.

## All three strategies by month

| Month | Sessions | S1 trades | S1 TP | S1 net | S2 trades | S2 TP | S2 net | S3 trades | S3 TP | S3 net |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2026-01 | 20 | 20 | 8 | -52.90 | 15 | 7 | -17.60 | 8 | 2 | -95.05 |
| 2026-02 | 20 | 18 | 9 | +40.00 | 14 | 8 | +64.20 | 8 | 3 | +3.60 |
| 2026-03 | 19 | 15 | 7 | +131.25 | 9 | 8 | +331.65 | 7 | 1 | -184.00 |
| 2026-04 | 20 | 19 | 9 | +120.15 | 7 | 2 | -65.60 | 12 | 5 | +52.65 |
| 2026-05 | 19 | 17 | 3 | -273.85 | 16 | 10 | +193.90 | 10 | 3 | -49.00 |
| 2026-06 | 21 | 21 | 9 | +93.60 | 17 | 4 | -254.65 | 7 | 3 | +18.80 |
| 2026-07 | 23 | 22 | 10 | +1.90 | 13 | 4 | -59.40 | 14 | 8 | +91.90 |
| 2026-08 | 21 | 20 | 6 | -129.20 | 15 | 5 | -93.15 | 12 | 4 | -29.80 |
| 2026-09 | 21 | 19 | 9 | +50.70 | 15 | 8 | +28.30 | 9 | 0 | -118.05 |
| 2026-10 | 20 | 20 | 8 | -35.60 | 12 | 4 | -100.70 | 13 | 5 | -8.30 |
| 2026-11 | 19 | 18 | 7 | -19.65 | 10 | 4 | +16.75 | 10 | 5 | +73.50 |
| 2026-12 | 15 | 15 | 5 | -116.50 | 13 | 5 | -50.35 | 8 | 1 | -90.85 |

## Direction and entry time

Full-period groups use the actual entry minute in IST. The noon split is descriptive only. Each group starts its own drawdown at zero.

| Strategy | Group | Trades | W / L | Win rate | TP rate | Gross | Cost | Net | PF | Max DD | Exp. | 1m net |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| S1 | CE | 108 | 39 / 69 | 36.1% | 36.1% | -84.75 | 216.00 | -300.75 | 0.823 | 466.70 | -2.78 | -300.75 |
| S1 | PE | 116 | 51 / 65 | 44.0% | 44.0% | +342.65 | 232.00 | +110.65 | 1.063 | 238.10 | +0.95 | +138.25 |
| S2 | CE | 81 | 36 / 45 | 44.4% | 44.4% | +148.25 | 162.00 | -13.75 | 0.988 | 292.45 | -0.17 | +5.15 |
| S2 | PE | 75 | 33 / 42 | 44.0% | 44.0% | +157.10 | 150.00 | +7.10 | 1.007 | 384.65 | +0.09 | +121.60 |
| S3 | CE | 54 | 18 / 36 | 33.3% | 33.3% | -62.50 | 108.00 | -170.50 | 0.759 | 271.60 | -3.16 | -170.50 |
| S3 | PE | 64 | 22 / 42 | 34.4% | 34.4% | -36.10 | 128.00 | -164.10 | 0.799 | 267.55 | -2.56 | -164.10 |

| Strategy | Group | Trades | W / L | Win rate | TP rate | Gross | Cost | Net | PF | Max DD | Exp. | 1m net |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| S1 | Before noon | 209 | 84 / 125 | 40.2% | 40.2% | +262.25 | 418.00 | -155.75 | 0.952 | 574.25 | -0.75 | -128.15 |
| S1 | Noon onward | 15 | 6 / 9 | 40.0% | 40.0% | -4.35 | 30.00 | -34.35 | 0.826 | 129.30 | -2.29 | -34.35 |
| S2 | Before noon | 134 | 59 / 75 | 44.0% | 44.0% | +249.75 | 268.00 | -18.25 | 0.991 | 592.95 | -0.14 | +115.15 |
| S2 | Noon onward | 22 | 10 / 12 | 45.5% | 45.5% | +55.60 | 44.00 | +11.60 | 1.051 | 91.35 | +0.53 | +11.60 |
| S3 | Before noon | 59 | 18 / 41 | 30.5% | 30.5% | -165.15 | 118.00 | -283.15 | 0.670 | 385.80 | -4.80 | -283.15 |
| S3 | Noon onward | 59 | 22 / 37 | 37.3% | 37.3% | +66.55 | 118.00 | -51.45 | 0.923 | 168.40 | -0.87 | -51.45 |

## S1 sensitivity · 2R

| Strategy | Window | Trades | W / L | Win rate | Gross | Cost | Net | PF | Max DD | Avg win | Avg loss | Exp. | TP / SL / EOD |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| S1-2R | H1 | 110 | 33 / 77 | 30.0% | -4.65 | 220.00 | -224.65 | 0.896 | 450.50 | 58.43 | 27.96 | -2.04 | 33 / 77 / 0 |
| S1-2R | H2 | 114 | 44 / 70 | 38.6% | +330.70 | 228.00 | +102.70 | 1.061 | 220.60 | 40.68 | 24.10 | +0.90 | 43 / 70 / 1 |
| S1-2R | Full | 224 | 77 / 147 | 34.4% | +326.05 | 448.00 | -121.95 | 0.968 | 450.50 | 48.29 | 26.12 | -0.54 | 76 / 147 / 1 |

S1 used identical entries and initial stops in both exit variants. Ledger rows marked S1-2R are separate sensitivity results.

## Independent one-minute order audit

All 498 primary trades and 224 sensitivity rows were checked minute by minute. The audit holds five-minute entry and bracket prices fixed and determines the order from the first eligible minute. For S2, a stop touched before the trigger cannot exit the position. When OHLC cannot establish order inside a minute, the adverse result is retained.

| Strategy | Window | 5m both | S2 entry SL | Changed | Unresolved | 1m net | 1m PF | 1m DD | 1m exp. | 1m TP / SL / EOD |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| S1 | H1 | 1 | 0 | 0 | 0 | +58.25 | 1.032 | 326.25 | +0.53 | 45 / 65 / 0 |
| S1 | H2 | 4 | 0 | 2 | 1 | -220.75 | 0.866 | 292.90 | -1.94 | 47 / 67 / 0 |
| S1 | Full | 5 | 0 | 2 | 1 | -162.50 | 0.953 | 471.80 | -0.73 | 92 / 132 / 0 |
| S2 | H1 | 0 | 11 | 2 | 0 | +366.40 | 1.348 | 299.00 | +4.70 | 41 / 37 / 0 |
| S2 | H2 | 1 | 13 | 1 | 0 | -239.65 | 0.783 | 269.75 | -3.07 | 31 / 47 / 0 |
| S2 | Full | 1 | 24 | 3 | 0 | +126.75 | 1.059 | 513.45 | +0.81 | 72 / 84 / 0 |
| S3 | H1 | 1 | 0 | 0 | 1 | -253.00 | 0.693 | 341.10 | -4.87 | 17 / 35 / 0 |
| S3 | H2 | 1 | 0 | 0 | 0 | -81.60 | 0.884 | 278.00 | -1.24 | 23 / 43 / 0 |
| S3 | Full | 2 | 0 | 0 | 1 | -334.60 | 0.781 | 430.60 | -2.84 | 40 / 78 / 0 |
| S1-2R | H1 | 2 | 0 | 1 | 0 | -161.80 | 0.924 | 450.50 | -1.47 | 34 / 76 / 0 |
| S1-2R | H2 | 2 | 0 | 1 | 1 | +119.20 | 1.071 | 220.60 | +1.05 | 44 / 69 / 1 |
| S1-2R | Full | 4 | 0 | 2 | 1 | -42.60 | 0.989 | 450.50 | -0.19 | 78 / 145 / 1 |

The both column counts ambiguous bars hitting both exits. S2 entry SL counts trigger bars touching the stop level. Changed counts exit category changes. Unresolved indicates one-minute bars where tick order is unknown.

| Variant | Entry IST | Side | Entry | SL | Target | Minute IST | Fallback |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| S3 | 2026-04-21 13:20 | CE | 24541.80 | 24539.85 | 24544.75 | 2026-04-21 13:20 | SL |
| S1 | 2026-10-22 10:30 | CE | 22714.15 | 22711.25 | 22718.50 | 2026-10-22 10:30 | SL |
| S1-2R | 2026-10-22 10:30 | CE | 22714.15 | 22711.25 | 22719.95 | 2026-10-22 10:30 | SL |

The following diagnostic separately deducts any extra jumps past order prices at one-minute opens. It leaves the original stop and target levels in place. These differences are excluded from the order-only results. Held minutes count the minutes inspected from fill through exit in each replay.

| Variant | Held minutes | Pre-entry stop | Entry gap pts | SL gap pts | 1m net | 1m less extra gaps |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| S1 | 5211 | 0 | 0.00 | 0.00 | -162.50 | -162.50 |
| S2 | 2777 | 4 | 0.00 | 0.00 | +126.75 | +126.75 |
| S3 | 2533 | 0 | 0.00 | 1.35 | -334.60 | -335.95 |
| S1-2R | 7451 | 0 | 0.00 | 0.00 | -42.60 | -42.60 |

## Frozen rules

- **S1 ORB Trend.** Combine the first three candles for the 09:15–09:30 high and low. From the 09:35 through 13:45 closes take the first eligible close above ORH and EMA20 for CE, or below ORL and EMA20 for PE. Use the nearer stop at the bar extreme or rounded OR midpoint. A skipped risk check permits a later qualifying close without requiring a fresh cross.
- **S2 Sweep Reversal.** A strict wick breach and close back through PDH or ORH with upper wick ≥ 40% gives a PE setup. Mirror for PDL or ORL and CE. Previous-day levels have label priority. Discard opposing simultaneous signals. Sweep closes run from 09:30 to 13:40. Enter one tick beyond the sweep extreme in the next five minutes only. A gap fills at the worse of the trigger and next open. The stop sits one tick beyond the opposite extreme. Check the actual initial risk against the sweep candle ATR.
- **S3 EMA Pullback.** Require EMA9 above EMA21 and close above the 09:15 open for CE. The preceding same-day candle must be green, above its EMA9 and close beyond the prior high. The green pullback candle must intersect the EMA9–EMA21 zone. Mirror for PE. Use closes from 09:35 to 13:45 with the stop one tick outside the pullback candle.
- **Shared execution.** One position and one trade per strategy per day. Use a 1.5R target. Skip risk above the smaller of 50 points and 1.5 × Wilder ATR14. The 0.05 grid rounds the midpoint and targets upward on an exact half-tick. S1 and S3 assume execution at signal close and first check exits on the next bar. S2 checks the trigger bar. Existing positions gap through stops at the five-minute open. Targets fill at their limit. Ambiguous bars use stop first. Check exits through the 15:10 bar, then square off at 15:15.

## Data and verification

- The [pinned one-minute archive](https://github.com/technovusin/nifty50-historical-data/tree/181fa5769d0139ec134d6c30619b8b03399e7a15/1min) matched the Git blob IDs. Each half has 119 regular sessions, 44,625 scored source minutes and 8,925 closed bars. All five-minute buckets contain five consecutive minutes. Each regular date had 75 bars with unique aligned timestamps and valid 0.05 tick prices. No volume was supplied.
- Warm-up used 2025-12-26, 2025-12-29, 2025-12-30, 2025-12-31 for H1 and 2026-06-24, 2026-06-25, 2026-06-29, 2026-06-30 for H2. Warm-ups are excluded from the half they initialize. Indicators continue across days. EMA uses the first warm-up close and ATR starts with 14 true ranges. Prior-day levels use the full regular session.
- Weekends, including February 1 and November 8, and the following weekday closures were excluded — 2026-01-15, 2026-01-26, 2026-03-03, 2026-03-26, 2026-03-31, 2026-04-03, 2026-04-14, 2026-05-01, 2026-05-28, 2026-06-26, 2026-09-14, 2026-10-02, 2026-10-20, 2026-11-10, 2026-11-24.
- H1 completed before H2. The H2 command checked hashes for the engine and H1 results. The dates were previously used in other strategy research. This is a frozen comparison on known historical data.
- Both forward-only runs matched. All 17,850 truncated replays matched the pending orders, entries and exits visible at each five-minute close for all variants. Zero lookahead mismatches were detected. The checks cannot validate real-world execution prices.

Engine SHA-256 `33cfca008959e5ec6fd15bb52bf6e2db983a0ac698ab65501b425d786f6234f5`  
H1 SHA-256 `cec3bf2cbdeba17627f29425471baa5957022497920aa938dfbd46fbfeae70d8`

## Reproduction

Run from the repository root with the pinned files in `.tools/fib-v3-oos-source` and the prior 15-minute stage results in `.tools/nifty-15m`.

```sh
node scripts/nifty-5m-strategy-screen.mjs h1
node scripts/nifty-5m-strategy-screen.mjs h2
node scripts/nifty-5m-report.mjs
```

