# Review notes (7 Dec 2026)

Verified by running: `npm ci` (0 vulnerabilities), `tsc --noEmit`, `next build`, production server against the bundled
mock NSE, and the sample fallback when NSE is unreachable. Real nseindia.com was NOT reachable from the review machine.

## Fixed in this version
1. Holidays: on a weekday exchange holiday the clock said "Open", so yesterday's full-day volume was compared with a
   partial-day expectation (about 5x at 10 AM) and nearly every stock showed "heavy volume". Now, if NSE's data
   timestamp is not today, the market is treated as closed. (lib/live.ts)
2. Volume fallback: when the 10-session bhavcopy history fails, volume was compared with the median stock, which
   rewards large caps for being large ("heavy buying interest"). It now earns no points and caps confidence at Low.
3. Delivery %: NSE's quote shows the last session's delivery during the day, but the app called it today's.
   It now checks the delivery date and labels it "last session" unless it is today's. (Unverified field: secWiseDelPosDate.)
4. Order book: pending buy/sell quantities are now only used while the market is open.
5. Day-range points no longer go to flat stocks (direction must be up or down).
6. Option chain v3 fallback: expiry is taken from the contract-info call if the v3 payload lacks it; clearer errors.
7. Live mode: after a failure with nothing cached, it no longer retries NSE on every request (waits NSE_CACHE_SECONDS).
8. Security headers (nosniff, frame DENY, referrer, permissions policy).
9. Wording: Learn page no longer says signals show "big buyers" or that 3 dots means every check agrees; top-3 cards
   say "no confirmed signal" when a list has fewer than 3 confirmed stocks.

## Still open (not changed)
- Untested against real NSE. Endpoints and field names follow open-source clients; expect at least one to need a tweak.
- First page load waits for a full refresh (about 20 s on the mock, likely 30-60 s live: 10 bhavcopy files plus up
  to 48 detail calls at a 350 ms gap). Consider serving a "warming up" state or loading bhavcopy in the background.
- Before the open and on weekends the bhavcopy average includes the session being shown (1 of 10 days), slightly
  understating relative volume.
- Index contribution uses current free-float market cap and ignores index capping; treat it as approximate.
- The volume curve (f^0.8) is a rough front-loaded shape; NSE intraday volume is U-shaped, so early-afternoon readings
  run high and the last hour runs low.
- No rate limiting on /api routes (they only read the shared cache, so impact is low). No CSP header.
- No automated tests; signals.ts is pure and easy to unit test.

## Restyle (8 Dec 2026)
Visual-only change to a clean, light trading-app look: white surfaces, hairline borders, green #00B386 for gains and
primary actions, red #EB5B3C for losses, top header with underlined section tabs, mobile bottom tab bar, chip-style index
tabs, softer tables and green/red charts. Dark mode kept. No data, signal or label logic changed (lib/ untouched).
Verified: npm ci, tsc --noEmit, next build, screenshots with DATA_MODE=sample.

## Simple calls home screen (8 Dec 2026)
- New home page "Today's calls": one BUY / SELL / WAIT call per index (Nifty 50, Bank Nifty, Fin Nifty, Nifty IT,
  Midcap Select) and for the top 3 buying / top 3 selling stocks, each with a confidence (1-3 dots), a one-line "why",
  and entry / stop-loss / target levels. Logic in lib/advice.ts (pure, no new data calls); explained on the Help page.
  - Index: momentum, position in day's range, breadth, volume-backed buying vs selling inside the index, PCR (half weight).
  - Stock: re-uses the existing volume-based signal (lib/signals.ts unchanged).
  - Levels: stop just beyond day low/high, clamped (stocks 0.7-3%, indices 0.4-1.5%), target = 2x risk.
- Watchlist (star a stock or add by symbol; saved in the browser's localStorage).
- "What changed" alert: compares each call with the previous refresh on this device; shows flips for 30 minutes.
- Old overview moved to /market ("Market overview"); nav renamed; Index details page shows the index call.
- Calls are inferences, not advice; the index call has no VWAP (NSE's index feed does not give one).
Verified: tsc --noEmit, next build, screenshots with DATA_MODE=sample (desktop, phone, dark). Not tested on real NSE.
