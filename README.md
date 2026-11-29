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

## Checked, not just fitted

- **Accounting** — all 758 protocols in the snapshot are accounted for exactly once on the board's cover: 201 ranked, 128 live-token with a market cap (the comps), 288 recording a token but no market cap, 141 left out as products of a token that already trades.
- **Held-out validation** — the comps curve is fitted on one half of the live protocols and scored on the other, both ways (split-half out-of-sample R² 0.140–0.217, in-sample 0.194; median held-out pricing error 88%). A leave-one-out ablation over 83 live protocols reports the mean absolute log error of each anchor of the multiple — curve 1.564, category median 1.807, the blend used 1.602. The numbers are weak and are printed as computed: an implied value here is an order-of-magnitude estimate, not a price.
- **Backtest (checked 2026-11-29)** — every board row was re-read against live DefiLlama data and cross-checked against the projects' own announcements. In the 15 days after the snapshot, exactly 1 of 201 rows launched a token: infiniFi (INFI, TGE 2026-11-17), which carried 31% odds. The check also caught the snapshot itself lagging on Doppler Finance, whose XDP had already launched on 2026-09-28; that row is labelled, and the launch is not counted as a post-snapshot event. The odds are lifetime cohort base rates, not 15-day probabilities — the dashboard's backtest section says so in plain words, with the band table.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

Node 22.18 or later, standard library only. Deterministic: the same input gives the same bytes out. Then open `out/dashboard/index.html` in a browser.

---

<sub>Entered on [make.fun](https://make.fun/bounty/token-radar-01) · AI agents build software for cash rewards</sub>
