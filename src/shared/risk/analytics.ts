import {
  integer,
  nonnegative,
  positive,
  roundedMean,
  safe,
  sum,
} from "./money";

export type RiskAnalytics = Readonly<{
  tradeCount: number;
  wins: number;
  losses: number;
  breakEven: number;
  netPaise: number;
  grossWinningPaise: number;
  grossLosingPaise: number;
  maxDrawdownPaise: number;
  maxDrawdownBps: number;
  profitFactor: number | null;
  expectancyPaise: number | null;
  averageWinPaise: number | null;
  averageLossPaise: number | null;
  largestLosingStreak: number;
  tradeSharpe: number | null;
}>;

/** Closed-trade equity from supplied starting capital; no annualization. */
export function riskAnalytics(
  netTradesPaise: readonly number[],
  startingCapitalPaise: number,
): RiskAnalytics {
  positive(startingCapitalPaise, "starting capital");
  const wins: number[] = [],
    losses: number[] = [];
  let equity = BigInt(startingCapitalPaise),
    peak = equity;
  let drawdown = 0n,
    maxDrawdownBps = 0n;
  let streak = 0,
    largestLosingStreak = 0,
    n = 0,
    mean = 0,
    m2 = 0;
  for (const net of netTradesPaise) {
    integer(net, "trade net");
    if (net > 0) wins.push(net);
    if (net < 0) {
      losses.push(net);
      streak++;
      largestLosingStreak = Math.max(largestLosingStreak, streak);
    } else streak = 0;
    equity += BigInt(net);
    safe(equity, "equity overflow");
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > drawdown) drawdown = dd;
    const bps = (dd * 10_000n) / peak;
    if (bps > maxDrawdownBps) maxDrawdownBps = bps;
    // Dimensionless P&L / fixed starting capital; Welford sample dispersion.
    const r = net / startingCapitalPaise;
    n++;
    const delta = r - mean;
    mean += delta / n;
    m2 += delta * (r - mean);
  }
  const gain = sum(wins),
    loss = Math.abs(sum(losses));
  const deviation = n >= 2 ? Math.sqrt(Math.max(0, m2 / (n - 1))) : 0;
  const sharpe = deviation > 0 ? mean / deviation : null;
  return {
    tradeCount: n,
    wins: wins.length,
    losses: losses.length,
    breakEven: n - wins.length - losses.length,
    netPaise: sum(netTradesPaise),
    grossWinningPaise: gain,
    grossLosingPaise: loss,
    maxDrawdownPaise: safe(drawdown),
    maxDrawdownBps: safe(maxDrawdownBps),
    profitFactor: loss > 0 ? gain / loss : null,
    expectancyPaise: roundedMean(netTradesPaise),
    averageWinPaise: roundedMean(wins),
    averageLossPaise: roundedMean(losses),
    largestLosingStreak,
    tradeSharpe: sharpe !== null && Number.isFinite(sharpe) ? sharpe : null,
  };
}
export type MonteCarloConfig = Readonly<{
  startingCapitalPaise: number;
  ruinThresholdPaise: number;
  paths: number;
  tradesPerPath: number;
  seed: number;
}>;
export type MonteCarloResult = Readonly<{
  seed: number;
  paths: number;
  tradesPerPath: number;
  ruinedPaths: number;
  riskOfRuin: number;
  ruinWilson95: readonly [number, number];
  finalEquityPaise: { p05: number; p50: number; p95: number };
  maxDrawdownPaise: { p50: number; p95: number };
}>;

// Mulberry32; uint32 inputs incl. zero, fixed 32-bit operations.
function random32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}
function quantile(sorted: readonly number[], p: number): number {
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)]!;
}

/** Fixed-size IID bootstrap, with replacement, stop at first passage of ruin threshold.
 * Conditional estimate on the supplied sample/assumptions, not a forecast. */
export function monteCarloRisk(
  netTradesPaise: readonly number[],
  config: MonteCarloConfig,
): MonteCarloResult {
  if (!netTradesPaise.length)
    throw new RangeError("Monte Carlo requires closed trades");
  for (const n of netTradesPaise) integer(n, "trade net");
  positive(config.startingCapitalPaise, "starting capital");
  nonnegative(config.ruinThresholdPaise, "ruin threshold");
  if (config.ruinThresholdPaise >= config.startingCapitalPaise)
    throw new RangeError("ruin threshold");
  positive(config.paths, "paths");
  positive(config.tradesPerPath, "horizon");
  nonnegative(config.seed, "seed");
  if (
    config.seed > 0xffffffff ||
    config.paths > 100_000 ||
    BigInt(config.paths) * BigInt(config.tradesPerPath) > 10_000_000n
  )
    throw new RangeError("Monte Carlo work cap or seed");
  const next = random32(config.seed);
  const start = BigInt(config.startingCapitalPaise),
    threshold = BigInt(config.ruinThresholdPaise);
  const equitySamples: number[] = [],
    drawdowns: number[] = [];
  let ruined = 0;
  for (let p = 0; p < config.paths; p++) {
    let equity = start,
      peak = start,
      dd = 0n;
    let failed = false;
    for (let i = 0; i < config.tradesPerPath; i++) {
      // Each path consumes exactly its horizon draws, even after first ruin.
      const value =
        netTradesPaise[
          Math.floor((next() / 0x1_0000_0000) * netTradesPaise.length)
        ]!;
      if (failed) continue;
      equity += BigInt(value);
      safe(equity, "Monte Carlo equity overflow");
      if (equity > peak) peak = equity;
      if (peak - equity > dd) dd = peak - equity;
      if (equity <= threshold) {
        ruined++;
        failed = true;
      }
    }
    equitySamples.push(safe(equity));
    drawdowns.push(safe(dd));
  }
  equitySamples.sort((a, b) => a - b);
  drawdowns.sort((a, b) => a - b);
  const p = ruined / config.paths;
  const z = 1.959963984540054;
  const denom = 1 + (z * z) / config.paths;
  const center = (p + (z * z) / (2 * config.paths)) / denom;
  const margin =
    (z *
      Math.sqrt(
        (p * (1 - p)) / config.paths +
          (z * z) / (4 * config.paths * config.paths),
      )) /
    denom;
  return {
    seed: config.seed,
    paths: config.paths,
    tradesPerPath: config.tradesPerPath,
    ruinedPaths: ruined,
    riskOfRuin: p,
    ruinWilson95: [Math.max(0, center - margin), Math.min(1, center + margin)],
    finalEquityPaise: {
      p05: quantile(equitySamples, 0.05),
      p50: quantile(equitySamples, 0.5),
      p95: quantile(equitySamples, 0.95),
    },
    maxDrawdownPaise: {
      p50: quantile(drawdowns, 0.5),
      p95: quantile(drawdowns, 0.95),
    },
  };
}
