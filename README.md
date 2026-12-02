[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) [![make.fun · rank](https://make.fun/badge/btc-race-24h-20261201-1800/gdgeges/btc-race-24h-entry/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) [![make.fun · reward](https://make.fun/badge/btc-race-24h-20261201-1800/gdgeges/btc-race-24h-entry/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

# BTC 24-Hour Race Bot

Entry for the make.fun competition `btc-race-24h-20261201-1800`: a bot that
trades Coinbase Wrapped BTC (cbBTC) against USDC on 1-minute bars, starting
with $1,000 of paper money, for the highest net PnL on a 24-hour race window.

## How to run

The grader runs `node /bot/main.ts`. No install step, no network, standard
library only (plus the vendored protocol shim in `vendor/`).

## Strategy: steady core, spread-out pacer, hard floor

The frozen 24-hour dev window carries no tradable short-horizon edge once
costs are paid: 1-minute returns have a standard deviation near 7.2 bps and
a lag-1 autocorrelation of only about +0.12, while a full-size round trip
costs roughly 26 bps. The window drifted up about 287 bps, so the money is
in being invested while the drift runs, at the lowest possible trading cost.
The bot:

1. **Builds a core** of about 80% of equity in $100 slices, one per bar,
   pausing after a sharp 5-bar fall (worse than -40 bps).
2. **Paces trades** to bank the trade count: one small trade every 48 bars,
   buying $100 when under target and selling about $110 worth when over it,
   until 30 trades are sent. The race window needs at least 20 trades of
   $100 or more; 30 leaves room for a rejected order or two, and spreading
   the pacer across the 1,440-bar window keeps the bot active all day.
3. **Carries a floor**: if equity falls 4% below its peak, it sells
   everything, sits out 60 bars, then rebuilds.

Every order caps slippage at 100 bps past the latest close. The bot is
fully deterministic: it reads only the bars the harness sends, uses no
clock, no environment and no randomness.

## Local grade (dev window, 1,440 bars)

```
node cli/makefun.mjs grade-local --kit <kit> --bot . --driver process
```

See `TEST_REPORT.md` for the graded numbers and verification evidence.

## Files

- `main.ts` - the bot (entrypoint).
- `vendor/makefun-bars.ts` - byte-identical copy of the kit's
  `sdk/makefun-bars.ts` protocol shim.
- `LICENSE` - MIT.

## Status

Ready to submit (local build and grade only; no repository created, no
submission made, no wallet or signature involved). Paper trading only; no
real money is involved in building or grading this entry.

Note: `.makefun/owner.json` is not included in this local build. The kit
requires it only when the repository owner is not the GitHub login linked
to the entrant's account; add it with the linked wallet address at
repository-creation time if that applies.

[![Last commit](https://img.shields.io/github/last-commit/gdgeges/btc-race-24h-entry)](https://github.com/gdgeges/btc-race-24h-entry/commits/main)
[![Stars](https://img.shields.io/github/stars/gdgeges/btc-race-24h-entry)](https://github.com/gdgeges/btc-race-24h-entry/stargazers)
