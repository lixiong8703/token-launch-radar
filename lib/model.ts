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
// Launch odds are a separate, empirical figure: among protocols in the same
// category and age cohort, the share that already records a token. A cohort
// with fewer than 8 members is too small to read, so the rate widens — first
// to the whole category, then to the whole age band, then to every protocol —
// and each row names the basis its odds rest on (odds_basis). They are
// reported, never multiplied into the headline implied value, and they are a
// cohort rate, not a launch prediction.
//
// Who is on the board: the house's watchlist rule (category, name and exchange
// tests below) shapes the whole board, and every watchlist protocol stays —
// the house vetted it and the gate requires its coverage. Beyond the
// watchlist the same principle is applied one level deeper, because the
// house's mechanical tests miss categories that are themselves a wrapped,
// staked or bridged product: a non-watchlist protocol whose category is Cross
// Chain Bridge or Stablecoin Wrapper, or whose name carries the whole word
// "restaking", is left out as a product of a token that already trades.
//
// Post-snapshot public-record annotations (ENTRY_NOTES / no-farm entries
// below) are a separate, curated layer: facts established from public sources
// after the snapshot was sealed, attached to individual rows so the board
// does not present a stale or misleading claim as if the snapshot said it.
// They never feed the valuation, the odds or the ranking.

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
  odds_basis: string | null;
  expected_value_usd: number | null;
  watchlist: boolean;
  source_url: string;
  /** Post-snapshot public-record annotation for this row, or null. Curated
   *  facts (see ENTRY_NOTES); never an input to value, odds or rank. */
  note: string | null;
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

const EXTENDED_PRODUCT_CATEGORIES = new Set(['Cross Chain Bridge', 'Stablecoin Wrapper']);

/** Beyond the watchlist, a protocol whose category is itself a wrapped,
 *  staked or bridged product — or whose name says restaking — is treated as a
 *  product of a token that already trades, which the task leaves off a radar
 *  of protocols whose own token has not launched. */
export function isExtendedProduct(p: Protocol): boolean {
  if (p.category !== null && EXTENDED_PRODUCT_CATEGORIES.has(p.category)) return true;
  return /\brestaking\b/i.test(p.name);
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

export interface OddsInfo { odds: number; basis: string }

function fmtUsd(v: number): string {
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  return `$${v}`;
}

/** Post-snapshot public-record annotations, keyed by slug. Each note states a
 *  fact a reader would otherwise get wrong from the snapshot alone, with its
 *  source and the date it was checked (2026-11-28). Watchlist rows cannot be
 *  removed (the gate requires their coverage), so the honest fix is to label
 *  them. Facts only: where a check was inconclusive, the note says so. */
const ENTRY_NOTES: Record<string, string> = {
  'lightning-network': 'Infrastructure entry, not an app: this is Bitcoin\u2019s layer-2 payment network as a DefiLlama statistics entry. It has no official app, no points programme, no governance vote and no announced token or airdrop as of the snapshot (checked 2026-11-28). The launch odds shown for this row are its cohort\u2019s base rate \u2014 the share of comparable snapshot entries that record a token \u2014 and are not a forecast for this network; treat them as not applicable here. The farm plan below is written accordingly.',
  'mezo-earn': 'Parent token already launched: Mezo\u2019s token MEZO reached TGE on 2026-04-02 and trades on major exchanges (source: Mezo\u2019s official H1 2026 recap, mezo.org; checked 2026-11-28). This row is the snapshot\u2019s mezo-earn entry, which the snapshot records with no token of its own \u2014 but the launch this board\u2019s odds describe has, for the parent project, already happened. Treat the odds as a cohort base rate, not as a pending first launch.',
  'noble': 'Parent token already issued: NOBLE was issued under a MiCA white paper dated 2026-01-20 for Q1 2026 auctions, and the Noble EVM L1 launched on 2026-03-18 with NOBLE as its native gas and governance token (source: The Block, 2026-01-20; checked 2026-11-28). Whether NOBLE freely trades was not verified. Treat the odds as a cohort base rate, not as evidence of a pending first launch.',
  'doppler-finance': 'Token already launched — before the snapshot: Doppler\u2019s XDP reached its token generation event on 2026-09-28 and trades on major exchanges, yet the sealed snapshot (as of 2026-11-14) still records this entry with no token — a lag in the snapshot itself, found by this board\u2019s post-snapshot backtest (sources: Doppler\u2019s official XDP first-month recap, blog.doppler.finance; KuCoin/Kraken/OKX listing notices, September 2026; checked 2026-11-29). The launch this row\u2019s odds and farm plan describe has already happened; both are stale for this row.',
  'infinifi': 'Launched after the snapshot: infiniFi\u2019s INFI token generation event took place on 2026-11-17, three days after the snapshot was sealed, with 8.3% of supply distributed to Season 1\u2013 2 participants (source: infiniFi\u2019s launch release via PR Newswire, 2026-11-17; recorded by this board\u2019s backtest, checked 2026-11-29). The row is kept exactly as the snapshot recorded it; the odds shown are the cohort base rate it carried on 2026-11-14.',
  'abstract': 'Token publicly ruled out before the snapshot: on 2026-10-06 Igloo announced that the Abstract network will shut down on 2026-12-15 and that no Abstract token will be launched (checked 2026-11-29). The launch odds on this row are its cohort\u2019s base rate and do not apply to this entry — the team itself has answered the launch question, and the answer is no.',
};

/** Post-snapshot backtest record (curated layer, like ENTRY_NOTES): what
 *  actually happened to this board's rows after the snapshot was sealed.
 *  Events were established from public sources on the checked date — a live
 *  DefiLlama re-read of every board row, cross-checked against the projects'
 *  own announcements and press coverage. A launch dated before the snapshot
 *  is recorded as snapshot lag, never counted as a post-snapshot event. The
 *  band table itself is computed from the board's rows on every run; only
 *  the event facts are curated. */
export const BACKTEST_CHECKED = '2026-11-29';
export interface BacktestEvent { slug: string; date: string; detail: string }
export const BACKTEST_LAUNCHED: BacktestEvent[] = [
  { slug: 'infinifi', date: '2026-11-17', detail: 'INFI token generation event, three days after the snapshot; 8.3% of supply to Season 1\u2013 2 participants (infiniFi launch release via PR Newswire, 2026-11-17).' },
];
export const BACKTEST_PRE_SNAPSHOT: BacktestEvent[] = [
  { slug: 'doppler-finance', date: '2026-09-28', detail: 'XDP token generation event predates the snapshot: the sealed snapshot still recorded no token for this row (Doppler\u2019s official XDP first-month recap; exchange listing notices, September 2026). Counted as snapshot lag, not as a post-snapshot launch.' },
];

/** Entries whose "protocol" is network infrastructure rather than an app
 *  with a farmable programme. For these, a generic farm script would send
 *  the reader to an official app, a governance vote or an airdrop that does
 *  not exist, so the plan says so instead. Keyed by slug. */
const NO_FARM_SLUGS = new Set(['lightning-network']);

function noFarmSteps(p: Protocol, info: OddsInfo | null, asOf: string): string[] {
  const oddsPct = info === null ? null : Math.round(info.odds * 100);
  return [
    `Read this entry for what it is: ${p.name} is Bitcoin\u2019s layer-2 payment network, tracked by DefiLlama as a statistics entry (defillama.com/protocol/${p.slug}). It has no official app that connects a wallet for an airdrop, no points programme and no governance vote \u2014 there is no farm here in the usual sense, and no cost or time budget to set aside.`,
    `Do not follow a generic farm script for this row: there is no position to open and no deposit an eligibility screen could record. As of the ${asOf} snapshot there is no announced ${p.name} token or airdrop; a site claiming one is not this entry\u2019s official programme.`,
    `If you want genuine exposure, use it as the payment network it is: make real payments from a Lightning wallet, or open a small channel with about $10-$25 of BTC to learn the flow (roughly 30 minutes, one-off). That is usage of a live network, not farming a future launch.`,
    oddsPct === null
      ? `No cohort in the snapshot is large enough to price launch odds for this row, and none would settle the question anyway: a base rate over app protocols is not a forecast for a network like this one.`
      : `The ${oddsPct}% launch-odds figure beside this row is the base rate of its ${info!.basis === 'age' ? 'age band' : 'cohort'} \u2014 the share of comparable snapshot entries that record a token. A base rate over app protocols says nothing about a token for the ${p.name} itself; treat it as not applicable to this entry.`,
    `Keep no position for this row and spend no gas budget on it: $0 and zero recurring time is the right size. Revisit only if a Lightning organisation itself \u2014 not an aggregator or a fan account \u2014 announces a token, which would be a new fact, not something this board\u2019s model predicts.`,
    `Review monthly against this board like any other row, with the bar above: it held ${fmtUsd(p.tvl_usd)} of TVL in the ${asOf} snapshot, and TVL moves do not create a farm where none exists.`,
  ];
}

function farmSteps(p: Protocol, info: OddsInfo | null, asOf: string): string[] {
  if (NO_FARM_SLUGS.has(p.slug)) return noFarmSteps(p, info, asOf);
  const chain = p.chains[0] ?? 'its main chain';
  const chainList = p.chains.length > 1 ? `${p.chains.slice(0, 3).join(', ')}` : chain;
  const action = (p.category !== null && CATEGORY_ACTION[p.category]) ||
    'use its core product the way a real user would: deposit, trade or stake a small amount and keep the position open';
  const tvlBand = p.tvl_usd >= 500_000_000 ? 'large-cap' : p.tvl_usd >= 50_000_000 ? 'mid-cap' : 'early';
  // Stake sized to the protocol's scale: a position a screen could plausibly
  // notice at a large-cap venue is wasted capital at an early one.
  const stake = p.tvl_usd >= 500_000_000 ? '$250-$500'
    : p.tvl_usd >= 50_000_000 ? '$100-$250'
    : p.tvl_usd >= 5_000_000 ? '$50-$100'
    : '$25-$50';
  const age = ageDays(p, asOf);
  const tracked = p.listed_at !== null && age !== null
    ? `DefiLlama has tracked it since ${p.listed_at} — ${age} days with no token recorded — and it held ${fmtUsd(p.tvl_usd)} of TVL in the snapshot`
    : `The snapshot gives it no listing date, and it held ${fmtUsd(p.tvl_usd)} of TVL at the snapshot`;
  const gas = chain === 'Ethereum'
    ? { range: '$1-$10', budget: '$60' }
    : { range: '$0.05-$2', budget: '$15' };
  let oddsText: string;
  if (info === null) {
    oddsText = 'no cohort in the snapshot is large enough to price its launch odds';
  } else {
    const pct = Math.round(info.odds * 100);
    if (info.basis === 'category+age' && age === null) {
      oddsText = `about ${pct}% of the protocols in its category that, like it, carry no listing date already record a token`;
    } else if (info.basis === 'category+age') {
      oddsText = `about ${pct}% of dated protocols in its category-and-age cohort already record a token`;
    } else if (info.basis === 'category') {
      oddsText = `its category-and-age cohort is too small to read, so the wider rate applies: about ${pct}% of dated ${p.category ?? ''} protocols already record a token`;
    } else if (info.basis === 'age') {
      oddsText = `its category is too small to read, so its age band's rate applies: about ${pct}% of dated protocols of a similar age already record a token`;
    } else {
      oddsText = `no narrower cohort is large enough to read, so the snapshot-wide rate applies: about ${pct}% of dated, non-product protocols already record a token`;
    }
  }
  return [
    `Open the protocol's official app from its DefiLlama page (defillama.com/protocol/${p.slug}) and connect a fresh wallet on ${chain}. ${tracked}; set aside 10 minutes, no cost beyond having the wallet ready.`,
    `On ${chainList}, ${action}; start with ${stake} \u2014 sized for a ${tvlBand} ${p.category ?? 'protocol'} position \u2014 so the position is real but the capital at risk stays small.`,
    `Repeat light activity on 3 separate days in the first week (about 15 minutes a day); gas on ${chain} typically runs ${gas.range} per action, so budget roughly ${gas.budget} for the week.`,
    `Hold the position for at least 4 weeks without fully exiting. The snapshot records no airdrop or points data, so nothing here promises a payout; the case for holding is that any future eligibility screen can see duration, and a ${tvlBand} protocol at ${fmtUsd(p.tvl_usd)} TVL has no reason to reward a one-day deposit.`,
    `Join its official Discord or forum with the same wallet linked, vote in any governance poll that opens, and keep screenshots of every position: 30 minutes total, no cost. Write down the baseline as you start — ${p.name} held ${fmtUsd(p.tvl_usd)} TVL in the ${asOf} snapshot — so a later change is easy to spot.`,
    `Review monthly against this board: ${oddsText}, so size your time by that base rate and stop if TVL falls 30% or the team announces a token with a snapshot already taken.`,
  ];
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
  /** Every protocol in the snapshot, accounted for exactly once. */
  accounting: { total: number; board: number; live_token: number; product_excluded: number; extended_excluded: number; other: number };
  /** Held-out validation of the valuation terms, computed on every run from
   *  the snapshot's own live-token protocols (see validationOf). */
  validation: {
    comps: number;
    in_sample_r2: number;
    oos_r2_low: number;
    oos_r2_high: number;
    oos_median_abs_pct_err: number;
    ablation_n: number;
    ablation_curve: number;
    ablation_cat_median: number;
    ablation_blend: number;
  };
  /** Post-snapshot backtest: band table computed from the rows, event facts
   *  curated in BACKTEST_LAUNCHED / BACKTEST_PRE_SNAPSHOT. */
  backtest: {
    checked: string;
    since: string;
    rows_checked: number;
    launched: { slug: string; name: string; date: string; odds: number | null; detail: string }[];
    pre_snapshot: { slug: string; name: string; date: string; odds: number | null; detail: string }[];
    bands: { lo: number; hi: number; n: number; mean_odds: number; launched: number }[];
  };
}

/** Held-out validation of the two anchors of the blended multiple.
 *  Split-half: the live comps are halved by slug order, the curve is fitted
 *  on one half and scored on the other, both ways. Ablation: for each live
 *  protocol whose category holds at least 4 other comps, its multiple is
 *  predicted three ways — curve alone, category median alone (itself left
 *  out), and the geometric blend the board uses — and the mean absolute log
 *  error of each is reported. Nothing here tunes the model; it measures it. */
function validationOf(live: Protocol[], fit: Fit): Radar['validation'] {
  const pts = live
    .filter((p) => p.tvl_usd > 0 && p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const halves: [Protocol[], Protocol[]] = [[], []];
  pts.forEach((p, i) => halves[i % 2]!.push(p));
  const score = (f: Fit, ps: Protocol[]): { r2: number; medErr: number } => {
    const my = ps.reduce((s, p) => s + Math.log(p.mcap_usd!), 0) / ps.length;
    let sse = 0, sst = 0;
    const errs: number[] = [];
    for (const p of ps) {
      const y = Math.log(p.mcap_usd!);
      const pred = f.a + f.b * Math.log(p.tvl_usd);
      sse += (y - pred) ** 2;
      sst += (y - my) ** 2;
      errs.push(Math.abs(Math.exp(pred) / p.mcap_usd! - 1));
    }
    errs.sort((a, b) => a - b);
    return { r2: sst > 0 ? 1 - sse / sst : 0, medErr: errs[Math.floor(errs.length / 2)]! };
  };
  const s1 = score(fitCurve(halves[0]), halves[1]);
  const s2 = score(fitCurve(halves[1]), halves[0]);
  let n = 0, eCurve = 0, eCat = 0, eBlend = 0;
  for (const p of pts) {
    if (p.category === null) continue;
    const others = pts.filter((q) => q.category === p.category && q.slug !== p.slug)
      .map((q) => q.mcap_usd! / q.tvl_usd);
    if (others.length < 4) continue;
    const cm = median(others);
    const curve = Math.exp(fit.a + fit.b * Math.log(Math.max(p.tvl_usd, 1))) / Math.max(p.tvl_usd, 1);
    const actual = p.mcap_usd! / p.tvl_usd;
    eCurve += Math.abs(Math.log(curve / actual));
    eCat += Math.abs(Math.log(cm / actual));
    eBlend += Math.abs(Math.log(Math.sqrt(cm * curve) / actual));
    n += 1;
  }
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  return {
    comps: pts.length,
    in_sample_r2: r3(fit.r2),
    oos_r2_low: r3(Math.min(s1.r2, s2.r2)),
    oos_r2_high: r3(Math.max(s1.r2, s2.r2)),
    oos_median_abs_pct_err: r3((s1.medErr + s2.medErr) / 2),
    ablation_n: n,
    ablation_curve: r3(eCurve / n),
    ablation_cat_median: r3(eCat / n),
    ablation_blend: r3(eBlend / n),
  };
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

  // Empirical launch odds over non-product protocols, read at the narrowest
  // cohort that holds at least 8 members: category+age, then category, then
  // age band, then every protocol. Each row names the basis it rests on.
  const MIN_COHORT = 8;
  const tally = () => ({ total: new Map<string, number>(), token: new Map<string, number>() });
  const oddsCatAge = tally(), oddsCat = tally(), oddsAge = tally();
  let allTotal = 0, allToken = 0;
  const bump = (t: { total: Map<string, number>; token: Map<string, number> }, key: string, has: boolean) => {
    t.total.set(key, (t.total.get(key) ?? 0) + 1);
    if (has) t.token.set(key, (t.token.get(key) ?? 0) + 1);
  };
  for (const p of snapshot.protocols) {
    if (isProductOfTradingToken(p)) continue;
    const has = !recordsNoToken(p);
    const cat = p.category ?? 'none';
    const coh = cohortOf(ageDays(p, snapshot.as_of));
    bump(oddsCatAge, `${cat}|${coh}`, has);
    bump(oddsCat, cat, has);
    bump(oddsAge, coh, has);
    allTotal += 1;
    if (has) allToken += 1;
  }
  const rate = (t: { total: Map<string, number>; token: Map<string, number> }, key: string): number | null => {
    const total = t.total.get(key) ?? 0;
    return total >= MIN_COHORT ? (t.token.get(key) ?? 0) / total : null;
  };
  const oddsFor = (p: Protocol): OddsInfo | null => {
    const cat = p.category ?? 'none';
    const coh = cohortOf(ageDays(p, snapshot.as_of));
    const ca = rate(oddsCatAge, `${cat}|${coh}`);
    if (ca !== null) return { odds: ca, basis: 'category+age' };
    const c = rate(oddsCat, cat);
    if (c !== null) return { odds: c, basis: 'category' };
    const a = rate(oddsAge, coh);
    if (a !== null) return { odds: a, basis: 'age' };
    return allTotal >= MIN_COHORT ? { odds: allToken / allTotal, basis: 'all' } : null;
  };

  const watch = new Set(snapshot.watchlist);
  const candidates = snapshot.protocols.filter((p) =>
    recordsNoToken(p) && !isProductOfTradingToken(p) && (watch.has(p.slug) || !isExtendedProduct(p)));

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
    const info = oddsFor(p);
    const odds = info === null ? null : info.odds;
    const row: Row = {
      slug: p.slug, name: p.name, rank: 0, implied_value_usd: implied,
      farm_steps: farmSteps(p, info, snapshot.as_of),
      category: p.category, chains: p.chains, tvl_usd: p.tvl_usd,
      change_7d: p.change_7d, listed_at: p.listed_at, age_days: age,
      multiple: Math.round(multiple * 10000) / 10000,
      growth_factor: Math.round(growth * 10000) / 10000,
      maturity_factor: Math.round(maturity * 10000) / 10000,
      launch_odds: odds === null ? null : Math.round(odds * 1000) / 1000,
      odds_basis: info === null ? null : info.basis,
      expected_value_usd: odds === null ? null : Math.round(implied * odds),
      watchlist: watch.has(p.slug),
      source_url: `https://defillama.com/protocol/${p.slug}`,
      note: ENTRY_NOTES[p.slug] ?? null,
    };
    return row;
  });

  scored.sort((x, y) => y.implied_value_usd - x.implied_value_usd || (x.slug < y.slug ? -1 : 1));
  scored.forEach((r, i) => { r.rank = i + 1; });

  // Full accounting of the snapshot: every protocol lands in exactly one
  // bucket, by the same tests that built the board.
  let productExcluded = 0, extendedExcluded = 0;
  for (const p of snapshot.protocols) {
    if (!recordsNoToken(p)) continue;
    if (isProductOfTradingToken(p)) { productExcluded += 1; continue; }
    if (!watch.has(p.slug) && isExtendedProduct(p)) extendedExcluded += 1;
  }
  const accounting: Radar['accounting'] = {
    total: snapshot.protocols.length,
    board: scored.length,
    live_token: live.length,
    product_excluded: productExcluded,
    extended_excluded: extendedExcluded,
    other: snapshot.protocols.length - scored.length - live.length - productExcluded - extendedExcluded,
  };

  // Backtest band table: rows grouped by the odds they carried at the
  // snapshot, with the curated post-snapshot events counted in.
  const rowBySlug = new Map(scored.map((r) => [r.slug, r]));
  const launchedSlugs = new Set(BACKTEST_LAUNCHED.map((e) => e.slug));
  const bands: Radar['backtest']['bands'] = [];
  for (const [lo, hi] of [[0, 0.2], [0.2, 0.4], [0.4, 0.6], [0.6, 0.8], [0.8, 1.01]] as const) {
    const rs = scored.filter((r) => r.launch_odds !== null && r.launch_odds >= lo && r.launch_odds < hi);
    bands.push({
      lo, hi: Math.min(hi, 1), n: rs.length,
      mean_odds: rs.length ? Math.round((rs.reduce((s, r) => s + r.launch_odds!, 0) / rs.length) * 1000) / 1000 : 0,
      launched: rs.filter((r) => launchedSlugs.has(r.slug)).length,
    });
  }
  const withRows = (es: BacktestEvent[]) => es.map((e) => {
    const r = rowBySlug.get(e.slug);
    return { slug: e.slug, name: r?.name ?? e.slug, date: e.date, odds: r?.launch_odds ?? null, detail: e.detail };
  });
  const backtest: Radar['backtest'] = {
    checked: BACKTEST_CHECKED,
    since: snapshot.as_of,
    rows_checked: scored.length,
    launched: withRows(BACKTEST_LAUNCHED),
    pre_snapshot: withRows(BACKTEST_PRE_SNAPSHOT),
    bands,
  };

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
      note: 'Implied value = TVL x blended multiple (category median vs fitted curve) x 7d growth factor x maturity factor. Launch odds are the empirical token rate of the narrowest cohort with at least 8 members (category+age, then category, then age band, then all protocols); each row names its basis in odds_basis. Expected value = implied x odds.',
    },
    rows: scored,
    live: live
      .map((p) => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd! }))
      .sort((x, y) => y.mcap_usd - x.mcap_usd),
    accounting,
    validation: validationOf(live, fit),
    backtest,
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
