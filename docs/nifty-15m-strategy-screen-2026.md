# NIFTY 50 · 15-minute strategy screen

**NO-GO for all three strategies.** None met all four thresholds in both halves. The result holds after checking each trade against the one-minute archive.

January 1 – December 21, 2026 IST · 238 regular sessions · 5,950 scored 15-minute bars · [CSV trade ledger](nifty-15m-strategy-screen-2026-trades.csv)

## Results at a glance

- **S1, opening-range breakout.** The 15-minute result went from −646.40 in H1 to +520.85 in H2. H2 cleared the return and trade-count gates, but its 312.25-point drawdown exceeded the 180-point limit. One-minute ordering reduced H2 drawdown to 308.05, still above the limit.
- **S2, sweep reversal.** Both halves lost points. The primary replay recorded 32 targets in 83 trades. The minute audit recovered one more target.
- **S3, EMA pullback.** It led the primary full-period ranking with +41.40. It took only 11 trades in H1 and 16 in H2. Its 11 target hits and three profitable time exits produced 14 wins.
- **Ranking depends on fill order.** Resolving intrabar order moved S1 from −125.55 to +47.95, slightly ahead of S3. S1 still lost 555.10 points in H1 under the minute audit.

## Pass criteria

Each half independently required PF ≥ 1.25, net expectancy > 2.00 points per trade, maximum drawdown < 180 points and at least 25 trades. All gates use unrounded results. The primary ranking uses net points from the conservative 15-minute replay. S1 at 2R is a separate sensitivity.

| Strategy | H1 failed gates | H2 failed gates | Verdict |
| --- | ---: | ---: | ---: |
| S1 | PF, expectancy, DD | DD | NO-GO |
| S2 | PF, expectancy, DD | PF, expectancy, DD | NO-GO |
| S3 | PF, expectancy, trades | trades | NO-GO |

## Master comparison · 1.5R

| Strategy | Window | Trades | W / L | Win rate | Gross | Cost | Net | PF | Max DD | Avg win | Avg loss | Exp. | TP / SL / EOD |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| S1 | H1 | 103 | 30 / 73 | 29.1% | -440.40 | 206.00 | -646.40 | 0.706 | 802.80 | 51.82 | 30.15 | -6.28 | 30 / 73 / 0 |
| S1 | H2 | 107 | 51 / 56 | 47.7% | +734.85 | 214.00 | +520.85 | 1.358 | 312.25 | 38.76 | 26.00 | +4.87 | 51 / 56 / 0 |
| S1 | Full | 210 | 81 / 129 | 38.6% | +294.45 | 420.00 | -125.55 | 0.966 | 838.00 | 43.60 | 28.35 | -0.60 | 81 / 129 / 0 |
| S2 | H1 | 38 | 16 / 22 | 42.1% | -132.85 | 76.00 | -208.85 | 0.763 | 368.30 | 41.97 | 40.01 | -5.50 | 15 / 22 / 1 |
| S2 | H2 | 45 | 19 / 26 | 42.2% | -134.00 | 90.00 | -224.00 | 0.751 | 308.80 | 35.61 | 34.64 | -4.98 | 17 / 26 / 2 |
| S2 | Full | 83 | 35 / 48 | 42.2% | -266.85 | 166.00 | -432.85 | 0.757 | 543.35 | 38.52 | 37.10 | -5.22 | 32 / 48 / 3 |
| S3 | H1 | 11 | 5 / 6 | 45.5% | -22.35 | 22.00 | -44.35 | 0.768 | 94.70 | 29.38 | 31.88 | -4.03 | 4 / 6 / 1 |
| S3 | H2 | 16 | 9 / 7 | 56.3% | +117.75 | 32.00 | +85.75 | 1.460 | 60.60 | 30.24 | 26.64 | +5.36 | 7 / 7 / 2 |
| S3 | Full | 27 | 14 / 13 | 51.9% | +95.40 | 54.00 | +41.40 | 1.110 | 115.20 | 29.94 | 29.05 | +1.53 | 11 / 13 / 3 |

H1 covers January 1 – June 30. H2 covers July 1 – December 21. Full combines the two scored sequences in time order, with a fresh four-session indicator warm-up in each half. No later December dates were scored. Each strategy runs separately, with one open position and at most one entry per session.

Figures are simulated spot index points. Gross excludes the 2-point flat cost. Wins, losses, profit factor, average win, absolute average loss and expectancy use net trade P&L. PF divides total gains by absolute losses. Drawdown measures peak-to-trough closed-trade equity from zero and carries across the half boundary for Full. TP, SL and EOD count target, stop and 15:15 time exits. EOD can produce a win or a loss.

## S1 sensitivity · 2R

| Strategy | Window | Trades | W / L | Win rate | Gross | Cost | Net | PF | Max DD | Avg win | Avg loss | Exp. | TP / SL / EOD |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| S1-2R | H1 | 103 | 23 / 80 | 22.3% | -704.75 | 206.00 | -910.75 | 0.625 | 1075.35 | 65.92 | 30.34 | -8.84 | 21 / 79 / 3 |
| S1-2R | H2 | 107 | 45 / 62 | 42.1% | +811.80 | 214.00 | +597.80 | 1.370 | 366.05 | 49.21 | 26.08 | +5.59 | 40 / 62 / 5 |
| S1-2R | Full | 210 | 68 / 142 | 32.4% | +107.05 | 420.00 | -312.95 | 0.923 | 1141.65 | 54.86 | 28.48 | -1.49 | 61 / 141 / 8 |

The 2R replay shared all 210 entries and initial stops with S1. Its trades are labeled S1-2R in the ledger and are excluded from the primary ranking.

## Monthly results · S3 leads the 15-minute replay

| Month | Sessions | Trades | W / L | Win rate | Net | PF | Max DD | Exp. | TP / SL / EOD |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2026-01 | 20 | 0 | 0 / 0 | — | 0.00 | — | 0.00 | — | 0 / 0 / 0 |
| 2026-02 | 20 | 3 | 1 / 2 | 33.3% | -15.20 | 0.693 | 49.45 | -5.07 | 1 / 2 / 0 |
| 2026-03 | 19 | 1 | 0 / 1 | 0.0% | -47.10 | 0.000 | 47.10 | -47.10 | 0 / 1 / 0 |
| 2026-04 | 20 | 2 | 2 / 0 | 100.0% | +73.80 | ∞ | 0.00 | +36.90 | 2 / 0 / 0 |
| 2026-05 | 19 | 0 | 0 / 0 | — | 0.00 | — | 0.00 | — | 0 / 0 / 0 |
| 2026-06 | 21 | 5 | 2 / 3 | 40.0% | -55.85 | 0.410 | 94.70 | -11.17 | 1 / 3 / 1 |
| 2026-07 | 23 | 1 | 1 / 0 | 100.0% | +25.00 | ∞ | 0.00 | +25.00 | 1 / 0 / 0 |
| 2026-08 | 21 | 3 | 1 / 2 | 33.3% | -39.40 | 0.134 | 45.50 | -13.13 | 1 / 2 / 0 |
| 2026-09 | 21 | 5 | 4 / 1 | 80.0% | +60.00 | 2.939 | 30.95 | +12.00 | 2 / 1 / 2 |
| 2026-10 | 20 | 4 | 2 / 2 | 50.0% | +47.60 | 1.964 | 49.40 | +11.90 | 2 / 2 / 0 |
| 2026-11 | 19 | 1 | 1 / 0 | 100.0% | +53.15 | ∞ | 0.00 | +53.15 | 1 / 0 / 0 |
| 2026-12 | 15 | 2 | 0 / 2 | 0.0% | -60.60 | 0.000 | 60.60 | -30.30 | 0 / 2 / 0 |

Monthly drawdown resets to zero. Months without trades are included. December ends on the 21st.

## One-minute execution audit

An independent minute walk checked all 320 primary trades and 210 sensitivity rows. It kept the original 15-minute entry and bracket prices, identified the first eligible minute for S2 and scanned forward only from entry. The first boundary touched determines the exit. When both occur within one minute, its opening price can establish priority. An unresolved tie uses the stop.

| Strategy | Window | 15m both | S2 entry SL | Changed | Unresolved | 1m net | 1m PF | 1m DD | 1m exp. | 1m TP / SL / EOD |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| S1 | H1 | 6 | 0 | 3 | 1 | -555.10 | 0.743 | 711.50 | -5.39 | 33 / 70 / 0 |
| S1 | H2 | 8 | 0 | 4 | 0 | +603.05 | 1.426 | 308.05 | +5.64 | 55 / 52 / 0 |
| S1 | Full | 14 | 0 | 7 | 1 | +47.95 | 1.013 | 742.50 | +0.23 | 88 / 122 / 0 |
| S2 | H1 | 0 | 4 | 0 | 0 | -208.85 | 0.763 | 368.30 | -5.50 | 15 / 22 / 1 |
| S2 | H2 | 0 | 7 | 1 | 0 | -148.00 | 0.830 | 308.80 | -3.29 | 18 / 25 / 2 |
| S2 | Full | 0 | 11 | 1 | 0 | -356.85 | 0.796 | 467.35 | -4.30 | 33 / 47 / 3 |
| S3 | H1 | 0 | 0 | 0 | 0 | -44.35 | 0.768 | 94.70 | -4.03 | 4 / 6 / 1 |
| S3 | H2 | 1 | 0 | 0 | 0 | +85.75 | 1.460 | 60.60 | +5.36 | 7 / 7 / 2 |
| S3 | Full | 1 | 0 | 0 | 0 | +41.40 | 1.110 | 115.20 | +1.53 | 11 / 13 / 3 |
| S1-2R | H1 | 6 | 0 | 3 | 1 | -791.50 | 0.668 | 979.40 | -7.68 | 24 / 76 / 3 |
| S1-2R | H2 | 3 | 0 | 2 | 0 | +626.75 | 1.391 | 359.45 | +5.86 | 42 / 60 / 5 |
| S1-2R | Full | 9 | 0 | 5 | 1 | -164.75 | 0.959 | 1039.10 | -0.78 | 66 / 136 / 8 |

“15m both” counts bars touching both active exits without an opening price that settles the order. “S2 entry SL” counts trigger bars reaching the stop price, which can happen before entry. “Changed” counts a different exit category. All bracket levels, both sets of outcomes, individual times and ambiguity flags are in the ledger.

- **January 29, 10:15 IST.** S1 PE entered at 25,211.65. That minute opened at 25,210.35 and ranged from 25,205.40 to 25,217.55. The 25,214.35 stop and both targets (25,207.60 and 25,206.25) were touched. Their exact order is unknowable from one-minute OHLC. This single entry affects two ledger rows. Both use SL, −4.70 each. Even a target-first fill would leave S1 negative in H1.
- **July 10 and July 13.** S2 touched the stop price before the entry minute. July 10 stopped later. On July 13 the CE order triggered at 11:07 and reached target at 12:14. The audited result changed from −32.40 to +43.60.
- **August 13, 10:52.** The minute opened 0.15 beyond the S1 stop within a 15-minute bar. The order-only audit holds the fill price fixed. Charging that extra 0.15 would put S1 at +47.80 for Full and S1-2R at −164.90. No other extra slippage was modeled.

## Monthly results · S1 leads after the minute audit

| Month | Sessions | Trades | W / L | Win rate | Net | PF | Max DD | Exp. | TP / SL / EOD |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2026-01 | 20 | 19 | 7 / 12 | 36.8% | -43.85 | 0.866 | 167.95 | -2.31 | 7 / 12 / 0 |
| 2026-02 | 20 | 16 | 5 / 11 | 31.3% | -174.65 | 0.511 | 226.60 | -10.92 | 5 / 11 / 0 |
| 2026-03 | 19 | 15 | 4 / 11 | 26.7% | -125.90 | 0.631 | 185.05 | -8.39 | 4 / 11 / 0 |
| 2026-04 | 20 | 17 | 6 / 11 | 35.3% | -41.65 | 0.893 | 126.95 | -2.45 | 6 / 11 / 0 |
| 2026-05 | 19 | 16 | 4 / 12 | 25.0% | -193.55 | 0.480 | 235.25 | -12.10 | 4 / 12 / 0 |
| 2026-06 | 21 | 20 | 7 / 13 | 35.0% | +24.50 | 1.066 | 214.20 | +1.23 | 7 / 13 / 0 |
| 2026-07 | 23 | 20 | 11 / 9 | 55.0% | +194.90 | 1.950 | 78.95 | +9.75 | 11 / 9 / 0 |
| 2026-08 | 21 | 18 | 7 / 11 | 38.9% | -99.35 | 0.671 | 149.20 | -5.52 | 7 / 11 / 0 |
| 2026-09 | 21 | 18 | 8 / 10 | 44.4% | -118.20 | 0.595 | 178.30 | -6.57 | 8 / 10 / 0 |
| 2026-10 | 20 | 20 | 12 / 8 | 60.0% | +263.70 | 2.215 | 95.70 | +13.19 | 12 / 8 / 0 |
| 2026-11 | 19 | 17 | 9 / 8 | 52.9% | +207.55 | 1.882 | 52.50 | +12.21 | 9 / 8 / 0 |
| 2026-12 | 15 | 14 | 8 / 6 | 57.1% | +154.45 | 1.948 | 106.60 | +11.03 | 8 / 6 / 0 |

## Frozen definitions

- **Shared.** Prices use integer 0.05 ticks. The OR midpoint and targets round to the nearest tick, with exact half-ticks rounded up in price. ATR(14) uses Wilder smoothing seeded with the first 14 true ranges. EMA starts at the first warm-up close, with smoothing 2/(length + 1). Both continue across sessions, including overnight gaps in true range. No volume is used. Risk must be positive and at most the smaller of 50 points and 1.5 times ATR at the completed signal close. Wider stops are skipped.
- **S1_15m_ORB_Trend.** The 09:15–09:30 candle sets the range. Enter at the first eligible close above both ORH and EMA20 for CE, or below ORL and EMA20 for PE. A risk rejection leaves later closes eligible without a fresh cross. Stop at the nearer of the candle extreme or rounded OR midpoint.
- **S2_15m_Sweep_Reversal.** A strict breach and close back through PDH or ORH requires an upper wick ≥ 40% of range. Reverse for PDL or ORL and the lower wick. Daily levels take label priority. Skip simultaneous opposing signals. The opening bar may sweep a prior-day level. Place a one-tick break order for the next 15-minute bar only. Gap entries fill at the worse of trigger and next open. Stop is one tick beyond the opposite sweep extreme. Check actual risk at fill with the sweep candle ATR.
- **S3_15m_EMA_Pullback.** Impulse means the preceding same-day candle was green, closed above its own EMA9 and above the preceding candle’s high for CE. Mirror for PE. The pullback range must overlap the closed candle’s EMA9–EMA21 zone. For CE require EMA9 > EMA21, a close above the 09:15 open and a green candle. Reverse all for PE. Enter at close with a stop one tick beyond the pullback extreme.

The entry window is 09:30–13:45 IST. S1 and S3 include the 13:45 close and start checking exits on the next bar. S2 uses a complete next bar ending no later than 13:45 and manages exits in the trigger bar. The primary model conservatively counts any stop touch there. Existing positions gap through stops at the 15-minute opening price and fill targets at the limit. Otherwise stops precede targets on ambiguous bars. Check exits through the bar ending 15:15 before closing any balance at that close.

## Data and verification

- **Source.** All input files matched the pinned Git blob IDs from [technovusin/nifty50-historical-data at 181fa5769d0139ec134d6c30619b8b03399e7a15](https://github.com/technovusin/nifty50-historical-data/tree/181fa5769d0139ec134d6c30619b8b03399e7a15/1min). Each half has 119 sessions, 44,625 source minutes and 2,975 scored bars. Every regular session has 375 aligned minutes and 25 consecutive 15-minute buckets. IST labels, unique timestamps, OHLC bounds and the tick grid passed. No missing regular dates or bars.
- **Warm-up.** H1 used 2025-12-26, 2025-12-29, 2025-12-30, 2025-12-31. H2 used 2026-06-24, 2026-06-25, 2026-06-29, 2026-06-30. These dates were excluded from scoring in the half they warmed. Prior-day highs and lows include the full preceding regular day through 15:30.
- **Exclusions.** Weekends including February 1 (375 minutes) and November 8 (55 minutes) were excluded. Weekday closures were 2026-01-15, 2026-01-26, 2026-03-03, 2026-03-26, 2026-03-31, 2026-04-03, 2026-04-14, 2026-05-01, 2026-05-28, 2026-06-26, 2026-09-14, 2026-10-02, 2026-10-20, 2026-11-10, 2026-11-24. [NSE calendar](https://nsearchives.nseindia.in/content/circulars/CMTR71775.pdf) and [January 15 closure](https://nsearchives.nseindia.com/content/circulars/CMTR72260.pdf).
- **Freeze.** H1 was scored before H2. The H2 command checked both the harness and H1 results against their recorded SHA-256 hashes. H2 is held out for this screen. Earlier research used overlapping dates on five-minute strategies. The split does not establish that all 2026 market history was previously unseen.
- **Lookahead.** Both forward-only iterator replays matched. All 5,950 truncated histories matched the full pending orders, entries and exits visible at each close across the four variants. Zero mismatches. The signal is known at close and the model assumes a fill at that price for S1 and S3. A prefix test cannot establish actual live fill quality.

Engine SHA-256 `d902f04f1c3ed504499be013d5da562e15f789ebd28ab8745929416be49c4087`  
H1 results SHA-256 `13a79e20e3fe688e68df823c7cb8d5b66cb57f149427562c11ab96254cd815f1`

## Reproduction

From the repository root with the pinned CSVs under `.tools/fib-v3-oos-source`, run these commands in order.

```sh
node scripts/nifty-15m-strategy-screen.mjs h1
node scripts/nifty-15m-strategy-screen.mjs h2
node scripts/nifty-15m-report.mjs
```

