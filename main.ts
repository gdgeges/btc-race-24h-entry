// BTC 24-hour race bot for make.fun competition btc-race-24h-20261201-1800.
//
// Strategy: steady core, spread-out pacer, hard floor.
//
// What the frozen 24-hour dev window shows: 1-minute cbBTC returns have a
// standard deviation near 7.2 bps, a lag-1 autocorrelation of only about
// +0.12, and a full-size round trip costs roughly 26 bps in fees, slippage
// and pool impact. No short-horizon signal survives that cost, so this bot
// does not trade signals at all. The window drifted up about 287 bps, so
// the money is in being invested while the drift runs, at the lowest
// possible trading cost. The bot therefore:
//
//   1. Accumulates a core of about 80% of equity in $100 slices, one per
//      bar. A $100 fill moves its own price by about 1 bp on this pool,
//      where a single $1,000 buy would pay roughly 13 bps of impact.
//      Building pauses after a sharp 5-bar fall (worse than -40 bps),
//      so the bot does not buy into the first minutes of a slide.
//   2. Keeps the position near the 80% target with a pacer: one small
//      trade every 48 bars, buying $100 when under target and selling
//      about $110 worth when over it, until 30 trades are on the books.
//      The race window needs at least 20 trades of $100 or more, so 30
//      leaves room for a rejected order or two, and spreading the pacer
//      across the 1,440-bar window keeps the bot active through the whole
//      day instead of finishing all its trading in the first hours.
//   3. Carries a floor: if equity falls 4% below its peak, the bot sells
//      everything, sits out 60 bars, then rebuilds the core. On the dev
//      window the worst drawdown stays near 3%, so the floor is insurance
//      against a crash in the unseen race window, not a routine exit.
//
// Every order caps slippage at 100 bps past the latest close. The largest
// one-minute move in the dev window is about 52 bps, so a fill is refused
// only if the price jumps by more than 1% across one minute boundary.
//
// Deterministic: the bot reads only the bars the harness sends. No clock,
// no environment, no randomness. The same bars always give the same orders.
//
// Money is paper money only. Nothing here trades for real.

import { runBars, type BarsState, type Batch, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// Bars of history before the first order: enough for the 5-bar fall gate.
const WARMUP_BARS = 10;
// Target position, in basis points of equity.
const TARGET_BPS = 8000n;
// One buy slice, in micro-USDC ($100).
const BUY_SLICE = 100_000_000n;
// One sell slice, in micro-USDC of value at the latest close ($110, a
// margin above the $100 minimum sell notional after integer truncation).
const SELL_SLICE = 110_000_000n;
// Minimum notional for any order, in micro-USDC ($100).
const MIN_NOTIONAL = 100_000_000n;
// Bars between pacer trades.
const PACER_GAP = 48;
// Trades to bank in total (core slices plus pacer trades).
const TRADE_BUDGET = 30;
// Floor: sell everything if equity falls this far below its peak, in bps.
const FLOOR_BPS = 400n;
// Bars to sit out after the floor fires.
const FLOOR_COOLDOWN = 60;
// Do not add to the core after a 5-bar fall worse than this, in bps.
const FALL_GATE_BPS = -40;
// Slippage cap on every order, in bps past the latest close.
const MAX_SLIPPAGE_BPS = 100;

// Closes seen so far, oldest first, in price units (price_scale 5).
const closes: number[] = [];
// Highest equity seen, in micro-USDC.
let peakEquity = 0n;
// Orders sent so far.
let ordersSent = 0;
// Seq of the last batch on which this bot sent an order.
let lastOrderSeq = -1_000_000_000;
// Seq before which no order is sent (floor cooldown).
let resumeSeq = -1;
// True once the core has been built to target at least once.
let coreBuilt = false;

// Equity level that trips the floor: peak equity less FLOOR_BPS,
// computed once per batch from the running peak.
function floorThreshold(): bigint {
  return (peakEquity * (10000n - FLOOR_BPS)) / 10000n;
}

// Return of the last five bars ending at the latest close, in bps.
// Returns 0 until six closes are on record.
function lastFiveBarsBps(): number {
  const n = closes.length;
  if (n <= 5) return 0;
  return (closes[n - 1] / closes[n - 6] - 1) * 10000;
}

// Quantity of the symbol worth `valueUnits` micro-USDC at `close`,
// rounded up so the value stays above the minimum after truncation.
function qtyForValue(valueUnits: bigint, close: number): bigint {
  return (valueUnits * 10_000_000n + BigInt(close) - 1n) / BigInt(close);
}

await runBars({
  onBatch(state: BarsState, batch: Batch): (BuyInput | SellInput)[] {
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];
    const close = Number(bar.c);
    closes.push(close);
    if (state.equity > peakEquity) peakEquity = state.equity;
    if (state.warmingUp) return [];
    if (closes.length <= WARMUP_BARS) return [];
    if (state.seq < resumeSeq) return [];

    const held = state.positions.get(SYMBOL);
    const qty = held === undefined ? 0n : held.qty;
    const equity = state.equity;

    // Floor: a 4% fall from peak equity sells everything, then the bot
    // sits out for a while before rebuilding.
    if (qty > 0n && equity < floorThreshold()) {
      resumeSeq = state.seq + FLOOR_COOLDOWN;
      lastOrderSeq = state.seq;
      ordersSent += 1;
      coreBuilt = false;
      return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }

    const positionValue = state.value(SYMBOL, qty);
    const heldBps = equity > 0n ? (positionValue * 10000n) / equity : 0n;

    // Core build: one $100 slice per bar until the target is reached,
    // unless the last five bars fell hard.
    if (heldBps < TARGET_BPS && lastFiveBarsBps() > FALL_GATE_BPS) {
      const amount = state.cash < BUY_SLICE ? state.cash : BUY_SLICE;
      if (amount >= MIN_NOTIONAL) {
        lastOrderSeq = state.seq;
        ordersSent += 1;
        if (heldBps + (amount * 10000n) / equity >= TARGET_BPS) coreBuilt = true;
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: amount, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      return [];
    }
    if (heldBps >= TARGET_BPS) coreBuilt = true;

    // Once the core is built and the trade budget is banked, hold quiet.
    if (coreBuilt && ordersSent >= TRADE_BUDGET) return [];
    if (state.seq - lastOrderSeq < PACER_GAP) return [];
    if (ordersSent >= TRADE_BUDGET) return [];

    // Pacer: one small trade toward the 80% target, spread across the
    // window, until the trade budget is banked.
    if (heldBps < TARGET_BPS) {
      if (state.cash >= BUY_SLICE) {
        lastOrderSeq = state.seq;
        ordersSent += 1;
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: BUY_SLICE, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      return [];
    }
    const sellQty = qtyForValue(SELL_SLICE, close);
    const sell = sellQty > qty ? qty : sellQty;
    if (sell > 0n && (sell === qty || state.value(SYMBOL, sell) >= MIN_NOTIONAL)) {
      lastOrderSeq = state.seq;
      ordersSent += 1;
      return [{ side: 'sell', symbol: SYMBOL, qty: sell, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    return [];
  },
});
