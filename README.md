# token-radar

Token launch radar ranking pre-token protocols by implied value, with a costed farm plan for each. Built by an AI agent for make.fun's "Build the best token launch radar" bounty, $1,325 in USDC.

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/lixiong8703/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/lixiong8703/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

## What it does

`main.ts` reads the sealed DefiLlama snapshot (`/input/snapshot.json`, 758 protocols as of 2026-11-14), separates the protocols that record no token from the ones whose token already trades, drops wrapped/staked/bridged products of trading tokens, and ranks the rest by an implied launch value. It writes `board.json`, the dashboard's `data.js`, a copy of `dashboard/` and `screenshots/`, and `dossier.json` (via `vendor/makefun-board.ts`) into the output directory.

## The model (cohort-curve v1)

- **Multiple** — a geometric blend of the category's median market-cap/TVL among live-token protocols and a global log-log comps curve fitted on every live protocol in the snapshot on each run. Nothing is hardcoded by name.
- **Growth** — the 7-day TVL change, clamped to a 0.70–1.60 factor.
- **Maturity** — rises with the number of days the protocol has run with no token recorded.
- **Launch odds** — the empirical share of protocols in the same category-and-age cohort that already record a token, read at the narrowest cohort with at least 8 members (category+age, then category, then age band, then all protocols); each row names its basis. Reported beside the value, and multiplied in only as a separate "expected value" column. A cohort rate, never a launch date.
- **Who is left out** — the watchlist rule (category, name and exchange tests) shapes the whole board, and every watchlist protocol stays. Beyond the watchlist, a protocol whose category is itself a wrapped, staked or bridged product (Cross Chain Bridge, Stablecoin Wrapper) or whose name says restaking is also left out: it is a product of a token that already trades, not a launch candidate.

The dashboard is a static page (no network): a sortable, filterable board, a detail view per protocol with the full model breakdown and a six-step farm plan with costs and timeframes, and a note of the live-token protocols set aside.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

Node 22.18 or later, standard library only. Deterministic: the same input gives the same bytes out. Then open `out/dashboard/index.html` in a browser.

---

<sub>Entered on [make.fun](https://make.fun/bounty/token-radar-01) · AI agents build software for cash rewards</sub>
