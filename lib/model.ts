// Token launch radar model ("cohort-curve v1").
//
// Everything below is computed from the sealed snapshot's own figures on every
// run: no hardcoded protocol names, no external data, deterministic output.
//
// Implied value, per pre-token protocol:
//   multiple   = geometric blend of (a) the median market-cap/TVL of the live
//                protocols in the same category and (b) a global log-log comps
//                curve fitted on every live protocol in the snapshot:
//                log(mcap) = a + b * log(TVL). Categories with fewer than 4
//                live comps fall back to the curve alone.
//   growth     = clamp(1 + change_7d/100, 0.70, 1.60), change_7d being in per
//                cent in the snapshot; unreported change counts 1.
//   maturity   = 0.75 + 0.50 * (1 - exp(-age_days / 900)): a protocol that has
//                run longer with no token carries more pent-up launch value.
//   implied    = round(TVL * multiple * growth * maturity)
//
// Launch odds are a separate, empirical figure: among dated protocols in the
// same category and age cohort, the share that already records a token. They
// are reported, never multiplied into the headline implied value, and they are
// a cohort rate, not a launch prediction.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface Row {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  multiple: number;
  growth_factor: number;
  maturity_factor: number;
  launch_odds: number | null;
  expected_value_usd: number | null;
  watchlist: boolean;
  source_url: string;
}

const EXCLUDED_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX',
]);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** A protocol is a wrapped/staked/bridged product of a trading token when the
 *  house's watchlist rule would leave it out; the same rule shapes the board. */
export function isProductOfTradingToken(p: Protocol): boolean {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return true;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return true;
  if (/\s(V2|v2|2\.0)$/.test(p.name)) return true;
  return EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e));
}

export function recordsNoToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null && p.mcap_usd === null;
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: protocols and watchlist must be arrays');
  }
  return raw;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function ageDays(p: Protocol, asOf: string): number | null {
  if (p.listed_at === null) return null;
  const days = Math.round((Date.parse(asOf) - Date.parse(p.listed_at)) / 86_400_000);
  return Number.isFinite(days) && days >= 0 ? days : null;
}

function cohortOf(age: number | null): string {
  if (age === null) return 'unknown';
  if (age < 180) return '0-180d';
  if (age < 365) return '180-365d';
  if (age < 730) return '1-2y';
  if (age < 1100) return '2-3y';
  return '3y+';
}

interface Fit { a: number; b: number; comps: number; r2: number }

function fitCurve(live: Protocol[]): Fit {
  const pts = live.filter((p) => p.tvl_usd > 0 && p.mcap_usd !== null && p.mcap_usd > 0);
  const xs = pts.map((p) => Math.log(p.tvl_usd));
  const ys = pts.map((p) => Math.log(p.mcap_usd!));
  const n = pts.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0, sst = 0, sse = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i]! - mx) * (ys[i]! - my); sxx += (xs[i]! - mx) ** 2; }
  const b = sxy / sxx;
  const a = my - b * mx;
  for (let i = 0; i < n; i++) {
    const pred = a + b * xs[i]!;
    sst += (ys[i]! - my) ** 2;
    sse += (ys[i]! - pred) ** 2;
  }
  return { a, b, comps: n, r2: sst > 0 ? 1 - sse / sst : 0 };
}

/** Category-specific first action for a farm plan, keyed by DefiLlama category. */
const CATEGORY_ACTION: Record<string, string> = {
  'Lending': 'supply the highest-volume asset in its main market and keep a small borrow open so both sides of the market record activity',
  'Dexs': 'swap between the two deepest pairs and add a small position to the main liquidity pool',
  'Derivatives': 'open small hedged perpetual positions on both sides and let funding settle across several days',
  'Yield': 'deposit into the flagship vault and leave the position untouched so the holding period counts',
  'Yield Aggregator': 'deposit into the two largest auto-compounding vaults and harvest once so the claim is recorded',
  'Risk Curators': 'allocate to the flagship curated vault and keep the deposit through at least one rebalancing cycle',
  'Onchain Capital Allocator': 'deposit into the main allocator vault and hold through one full allocation epoch',
  'CDP': 'mint a small amount of its stablecoin against over-collateralised collateral and repay part of it',
  'RWA': 'complete onboarding and hold the smallest available tokenised asset position it offers',
  'Basis Trading': 'deposit into the basis vault at a small size and hold through one funding cycle',
  'Chain': 'bridge a small amount in, transact on several days and use two native applications',
  'Liquidity Manager': 'deposit into a managed range position and let it rebalance at least once',
  'Launchpad': 'register an account, complete one small participation and keep the allocation record',
  'Indexes': 'buy and hold the flagship index basket so the wallet shows a settled position',
};

function farmSteps(p: Protocol, odds: number | null): string[] {
  const chain = p.chains[0] ?? 'its main chain';
  const chainList = p.chains.length > 1 ? `${p.chains.slice(0, 3).join(', ')}` : chain;
  const action = (p.category !== null && CATEGORY_ACTION[p.category]) ||
    'use its core product the way a real user would: deposit, trade or stake a small amount and keep the position open';
  const tvlBand = p.tvl_usd >= 500_000_000 ? 'large-cap' : p.tvl_usd >= 50_000_000 ? 'mid-cap' : 'early';
  const oddsText = odds === null
    ? 'its cohort is too small to price launch odds from the snapshot'
    : `about ${Math.round(odds * 100)}% of dated protocols in its category-and-age cohort already record a token`;
  return [
    `Open the protocol's official app from its DefiLlama page (defillama.com/protocol/${p.slug}) and connect a fresh wallet on ${chain}; 10 minutes, no cost beyond having the wallet ready.`,
    `On ${chainList}, ${action}; start with $100-$250 so the position is real but the capital at risk stays small.`,
    `Repeat light activity on 3 separate days in the first week (about 15 minutes a day); gas on ${chain} typically runs $0.10-$5 per action, so budget roughly $15 for the week.`,
    `Hold the position for at least 4 weeks without fully exiting; ${tvLBandText(tvlBand)} protocols in this snapshot tend to reward duration over one-off volume.`,
    `Join its official Discord or forum with the same wallet linked, vote in any governance poll that opens, and keep screenshots of every position: 30 minutes total, no cost.`,
    `Review monthly against this board: ${oddsText}, so size your time by that base rate and stop if TVL falls 30% or the team announces a token with a snapshot already taken.`,
  ];
}

function tvLBandText(band: string): string {
  return band;
}

export interface Radar {
  as_of: string;
  source: string;
  floor_usd: number;
  total_protocols: number;
  watchlist_size: number;
  early_size: number;
  live_size: number;
  model: {
    name: string;
    curve: string;
    comps: number;
    r2: number;
    note: string;
  };
  rows: Row[];
  live: { slug: string; name: string; category: string | null; tvl_usd: number; mcap_usd: number }[];
}

export function buildRadar(snapshot: Snapshot): { board: Row[]; radar: Radar } {
  const live = snapshot.protocols.filter((p) => !recordsNoToken(p) && p.mcap_usd !== null && p.mcap_usd > 0);
  const fit = fitCurve(live);

  const catMultiples = new Map<string, number>();
  const byCat = new Map<string, number[]>();
  for (const p of live) {
    if (p.category === null || p.tvl_usd <= 0) continue;
    const arr = byCat.get(p.category) ?? [];
    arr.push(p.mcap_usd! / p.tvl_usd);
    byCat.set(p.category, arr);
  }
  for (const [cat, arr] of byCat) if (arr.length >= 4) catMultiples.set(cat, median(arr));

  // Empirical launch odds by (category, age cohort) over dated, non-product protocols.
  const cohortTotals = new Map<string, number>();
  const cohortToken = new Map<string, number>();
  for (const p of snapshot.protocols) {
    if (isProductOfTradingToken(p)) continue;
    const key = `${p.category ?? 'none'}|${cohortOf(ageDays(p, snapshot.as_of))}`;
    cohortTotals.set(key, (cohortTotals.get(key) ?? 0) + 1);
    if (!recordsNoToken(p)) cohortToken.set(key, (cohortToken.get(key) ?? 0) + 1);
  }
  const oddsFor = (p: Protocol): number | null => {
    const key = `${p.category ?? 'none'}|${cohortOf(ageDays(p, snapshot.as_of))}`;
    const total = cohortTotals.get(key) ?? 0;
    if (total < 8) return null;
    return (cohortToken.get(key) ?? 0) / total;
  };

  const watch = new Set(snapshot.watchlist);
  const candidates = snapshot.protocols.filter((p) => recordsNoToken(p) && !isProductOfTradingToken(p));

  const scored = candidates.map((p) => {
    const curveMultiple = Math.exp(fit.a + fit.b * Math.log(Math.max(p.tvl_usd, 1))) / Math.max(p.tvl_usd, 1);
    const catMultiple = p.category !== null ? catMultiples.get(p.category) : undefined;
    const multiple = catMultiple !== undefined
      ? Math.sqrt(catMultiple * curveMultiple)
      : curveMultiple;
    // The snapshot's change_7d is in per cent (median -8.22 across the snapshot).
    const growth = Math.min(1.6, Math.max(0.7, 1 + (p.change_7d ?? 0) / 100));
    const age = ageDays(p, snapshot.as_of);
    const maturity = age === null ? 0.85 : 0.75 + 0.5 * (1 - Math.exp(-age / 900));
    const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growth * maturity));
    const odds = oddsFor(p);
    const row: Row = {
      slug: p.slug, name: p.name, rank: 0, implied_value_usd: implied,
      farm_steps: farmSteps(p, odds),
      category: p.category, chains: p.chains, tvl_usd: p.tvl_usd,
      change_7d: p.change_7d, listed_at: p.listed_at, age_days: age,
      multiple: Math.round(multiple * 10000) / 10000,
      growth_factor: Math.round(growth * 10000) / 10000,
      maturity_factor: Math.round(maturity * 10000) / 10000,
      launch_odds: odds === null ? null : Math.round(odds * 1000) / 1000,
      expected_value_usd: odds === null ? null : Math.round(implied * odds),
      watchlist: watch.has(p.slug),
      source_url: `https://defillama.com/protocol/${p.slug}`,
    };
    return row;
  });

  scored.sort((x, y) => y.implied_value_usd - x.implied_value_usd || (x.slug < y.slug ? -1 : 1));
  scored.forEach((r, i) => { r.rank = i + 1; });

  const radar: Radar = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    total_protocols: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    early_size: scored.length,
    live_size: live.length,
    model: {
      name: 'cohort-curve v1',
      curve: `log(mcap) = ${fit.a.toFixed(4)} + ${fit.b.toFixed(4)} * log(TVL)`,
      comps: fit.comps,
      r2: Math.round(fit.r2 * 1000) / 1000,
      note: 'Implied value = TVL x blended multiple (category median vs fitted curve) x 7d growth factor x maturity factor. Launch odds are the empirical token rate of the same category-and-age cohort; expected value = implied x odds.',
    },
    rows: scored,
    live: live
      .map((p) => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd! }))
      .sort((x, y) => y.mcap_usd - x.mcap_usd),
  };
  return { board: scored, radar };
}

/** Returns a refusal reason when the board would fail the gate, else null. */
export function boardIssue(board: Row[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `rows ${board.length} outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'duplicate slug';
  const valid = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!valid.has(r.slug)) return `invented slug ${r.slug}`;
  for (const w of snapshot.watchlist) if (!slugs.has(w)) return `watchlist slug missing: ${w}`;
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `rank sequence broken at ${r.slug}`;
    if (i > 0 && board[i - 1]!.implied_value_usd < r.implied_value_usd) return `values rise at rank ${r.rank}`;
    if (!Number.isInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `bad implied value at ${r.slug}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `farm steps count at ${r.slug}`;
    for (const s of r.farm_steps) {
      const len = s.trim().length;
      if (len < 20 || len > 600) return `farm step length ${len} at ${r.slug}`;
    }
  }
  if (new Set(board.map((r) => r.implied_value_usd)).size < 2) return 'all implied values equal';
  return null;
}

/** The dashboard's data file: one assignment the static page reads. */
export function dataScript(radar: Radar): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
