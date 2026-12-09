# Market Pulse: NSE market analyser

A plain-language dashboard for the Indian stock market (NSE):

- **Buying & selling**: the top 10 stocks with buying pressure, the top 10 with selling pressure, and the strongest 3 of each, with a plain-English reason for every signal.
- **Volume-based inference**: each stock is checked for unusual volume (vs its own 10-session average, adjusted for time of day), price direction, position in the day's range, delivery %, order-book imbalance and futures open interest.
- **Big players**: FII and DII cash-market flows, bulk and block deals with client names, heaviest money flow, and futures positioning (long build-up, short build-up, short covering, long unwinding).
- **Index analysis**: Nifty 50, Bank Nifty, Fin Nifty, Nifty IT and Midcap Select separately: points contributed by each stock, breadth, put-call ratio and option call/put walls, gainers and losers, plus every NSE index.
- **Prediction**: a rule-based outlook for the next 1–5 sessions per index (Bullish / Neutral / Bearish, confidence, support and resistance, likely weekly range, what would change the view), plus the stocks with the strongest and weakest setups. Indicator-driven, not a forecast.
- Light and dark themes, works on phones, refreshes itself every minute.

> **Educational only. Not investment advice.** The app reads public data and does arithmetic. It never places orders.
> Buying and selling signals are *inferences* from public data, not confirmed orders from any investor, and not forecasts.

## How it works

```
Browser ──every 60 s──▶ /api/snapshot (Next.js route, Node runtime)
                              │  in-memory cache (NSE_CACHE_SECONDS), stale-while-revalidate,
                              │  one refresh at a time
                              ▼
                       lib/live.ts ──▶ nseindia.in public JSON (cookie session, request gap)
                              │         nsearchives.nseindia.com bhavcopy CSV (10 sessions, once a day)
                              ▼
                       lib/signals.ts  buying / selling inference and ranking
```

If NSE can't be reached and `DATA_MODE=auto`, the API serves **generated sample data** instead. It is labelled
"Sample data" in the header badge and in a banner on every page. With `DATA_MODE=live` the API returns HTTP 503 instead.

### Data sources (all unofficial use of NSE's public website)

| What | Endpoint |
|---|---|
| Index levels, advances/declines | `/api/allIndices` |
| Index constituents with price, volume, value, free-float market cap | `/api/equity-stockIndices?index=…` |
| FII / DII provisional cash flows | `/api/fiidiiTradeReact` |
| Bulk and block deals | `/api/snapshot-capital-market-largedeal` |
| Option chain (PCR, call/put walls) | `/api/option-chain-indices` (falls back to `option-chain-v3`) |
| Order book and today's delivery % | `/api/quote-equity?symbol=…&section=trade_info` |
| Futures open-interest change | `/api/quote-derivative?symbol=…` |
| Usual volume and delivery % (10 sessions) | `nsearchives.nseindia.com/products/content/sec_bhavdata_full_DDMMYYYY.csv` |

The detailed per-stock calls (order book, delivery, futures) are only made for the strongest candidates
(`NSE_DETAIL_STOCKS`, default 24) and cached for 3 minutes, to stay polite to NSE.

### The signal rules (lib/signals.ts)

Points are added for buying evidence and subtracted for selling evidence:

| Evidence | Points |
|---|---|
| Volume ≥ 2× usual for this time of day, in the direction of the move (only when the stock's own 10-session history is available) | ±2 |
| Volume ≥ 1.3× usual | ±1 |
| Price move of 1% or more | ±1 |
| Trading in the top / bottom quarter of the day's range | ±1 |
| Delivery % at least 1.2× its usual level (and ≥ 35%) | ±1 |
| Waiting buy vs sell orders imbalanced by more than 25% (market hours only) | ±1 |
| Futures: long build-up / short build-up | ±1 |
| Futures: short covering / long unwinding | ±0.5 |

Delivery % is published by NSE after the close, so during market hours the rule uses the last session's figure and says so in the reason.
If NSE's data is not from today (an exchange holiday), the market is treated as closed so full-day volume is not mistaken for a spike.

Total ≥ 2 is **Buying**, ≤ −2 is **Selling**, otherwise **Weak / no clear signal**. Confidence: High at 5+ points, Medium at 3+, else Low; capped at Low when volume is below normal or the stock's usual volume is unknown.
The top 10 lists rank rising (or falling) stocks by this score; the top 3 are the strongest stocks in those lists with a confirmed signal.

## Charts (line and candles, 1m / 5m / 15m / 30m)

The **Charts** tab (and the top of **Index details**) draws today's price for any index or stock, as a line or as candles,
with 1, 5, 15 or 30-minute candles, volume bars for stocks, yesterday's close as a dotted line and, when the call is BUY or SELL,
its entry, stop-loss and target as dashed lines. Every stock name and index card links to its chart. While the market is open
(9:15 AM–3:30 PM IST) the chart reloads every 30 seconds. Charts use [TradingView Lightweight Charts](https://www.tradingview.com/lightweight-charts/) (Apache 2.0; its licence asks for the small TradingView logo on the chart).

```
Browser ──every 30 s (market open)──▶ /api/chart?kind=index|stock&symbol=…&tf=1|5|15|30
                                          │ one fetch per symbol, cached 20–60 s (10 min when closed),
                                          │ every timeframe is built from it (lib/candles.ts)
                                          ▼
                                     lib/chart.ts ──▶ NSE (first source that answers wins)
```

| For | Tried in order | Gives |
|---|---|---|
| Index | `/api/NextApi/apiClient?functionName=getGraphChart&type=NIFTY%2050&flag=1D`, then `/api/chart-databyindex?index=NIFTY%2050&indices=true` | price ticks (an index has no volume) |
| Stock | `charting.nseindia.in/v1/charts/symbolHistoricalData` (token from `/v1/exchanges/symbolsDynamic`), then `GetQuoteApi?functionName=getSymbolChartData&symbol=SBIN-EQ&days=1D`, then `/api/chart-databyindex?index=SBINEQN` | 1-minute OHLC with volume; the fallbacks give ticks without volume |

Ticks are grouped into candles from the 9:15 open. NSE's tick timestamps are usually IST written as UTC; the code detects that and converts.
If every source fails: `DATA_MODE=auto` draws **sample candles**, labelled "Sample" on the chart; `DATA_MODE=live` returns 503; an unknown
stock symbol returns 404 while live data is working. `/api/health` shows which chart source answered last, or why it failed.

These endpoint and field names come from open-source NSE clients (stock-nse-india 1.4) and the mock server; **they have not been checked against
real NSE responses yet.** If charts show "Sample" while the rest of the app is live, open `/api/health` and look at `charts.lastSources`.

## Prediction tab (rule-based outlook)

`/prediction`, served by `GET /api/outlook` (`lib/outlook.ts`, `lib/indicators.ts`, `lib/history.ts`).

For each of the five indices, evidence adds or removes points:

| Evidence | Points |
|---|---|
| Trend: price above / below its 20-day average, 20-day above / below the 50-day (or the 20-day's slope with < 50 sessions) | ±2 |
| Momentum: RSI(14) 60+ up, ≤ 40 down; above 75 or below 25 counts only ¼ (stretched markets often pause) | ±1 |
| MACD(12, 26, 9) above / below its signal line, widening or narrowing | ±1 |
| Today's BUY / SELL / WAIT index call (`lib/advice.ts`) | ±1.5 |
| Breadth: share of the index's stocks above their own 20-day average | ±1 |
| FII net cash flow of ₹1,000 cr or more | ±½ |

Total ≥ +2 = Bullish, ≤ −2 = Bearish, otherwise Neutral. Confidence comes from the size of the total and how much
of the evidence agrees; it drops a step when India VIX is ≥ 20 or up 8%+ today, and is Low with < 20 sessions of history.
Levels are pivot points, 20/50-day averages, the 20-day high/low, today's range and option call/put walls. The likely
weekly range is one standard deviation of the last 20 daily moves × √5. Stock setups add trend, RSI, 20-day breakouts,
the 5-session move and today's volume signal.

Daily history comes from NSE's end-of-day archive: `content/indices/ind_close_all_DDMMYYYY.csv` (60 sessions) and
`products/content/sec_bhavdata_full_DDMMYYYY.csv` (30 sessions), loaded once a day in the background through the same
rate-limited client (about a minute the first time; the page shows progress and firms up as it loads). Stock bars are
adjusted for splits and bonuses using NSE's `PREV_CLOSE`. Sample mode uses made-up history, labelled as such; real prices
never get made-up history. Sensex is a BSE index and isn't covered. The rules have **not** been backtested.

## Requirements

- Node.js 20.9 or newer (22 LTS recommended)
- A server that can reach `www.nseindia.in` (NSE moved from nseindia.com; the old address redirects there). **NSE blocks many cloud and data-centre IP ranges.** A server in India,
  or a home/office machine, works far more reliably than a US cloud region or serverless platform. Check with
  `curl -I https://www.nseindia.in` from the server before deploying.

## Run it

```bash
npm ci
cp .env.example .env.local     # optional: adjust settings
npm run dev                    # http://localhost:3000 (development)

npm run build
npm start                      # production server on port 3000 (PORT=8080 npm start to change)
```

Check the data feed at `GET /api/health`. It shows the data mode, last refresh, last error and the status of every source.

### Settings (`.env.local` or environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `DATA_MODE` | `auto` | `auto` = live with labelled sample fallback; `live` = live only (503 on failure); `sample` = always sample |
| `NSE_CACHE_SECONDS` | `60` | How long one NSE snapshot is reused (minimum 20) |
| `NEXT_PUBLIC_REFRESH_SECONDS` | `60` | How often the browser asks for new data. **Set at build time** (it is compiled into the page) |
| `NSE_DETAIL_STOCKS` | `24` | Candidates that get order-book, delivery and futures checks |
| `NSE_REQUEST_GAP_MS` | `350` | Minimum gap between NSE requests |
| `NSE_TRANSPORT` | `auto` | `auto` = Node, then the `curl` program if Node is reset or refused; `node`; `curl` |
| `NSE_IP_FAMILY` | `auto` | `auto` tries the normal route, then IPv4 only (for broken IPv6 routes); `4` uses IPv4 only straight away |
| `NSE_UNIVERSE` | `NIFTY 200` | Index whose stocks feed the top-10 lists (e.g. `NIFTY 500`) |
| `HISTORY_INDEX_SESSIONS`, `HISTORY_STOCK_SESSIONS` | `60`, `30` | Daily sessions of history the Prediction tab loads |
| `NSE_BASE_URL`, `NSE_ARCHIVE_URL`, `NSE_CHART_URL` | NSE | Testing only: point at the mock server |

## Troubleshooting: the app shows "Sample data"

Open **http://localhost:3000/api/health?probe=1**. The `probe` part makes one test request to NSE and the answer says what happened:

| `probe.error` / `lastError` | Meaning and fix |
|---|---|
| `ENOTFOUND` / DNS lookup failed | No internet or DNS problem on this machine. Check the connection, then try `ping www.nseindia.in`. |
| `ECONNRESET` / connection reset | NSE, a firewall, a VPN or antivirus closed the connection. Turn off the VPN, try another network (home Wi-Fi or a phone hotspot), and pause HTTPS scanning in antivirus. |
| `ETIMEDOUT` / no answer | The network blocks or drops the connection. Same checks as above. |
| `UNABLE_TO_VERIFY_LEAF_SIGNATURE` or other certificate errors | A company proxy or antivirus is replacing HTTPS certificates. Export its root certificate and start with `NODE_EXTRA_CA_CERTS=/path/to/cert.pem npm start`. |
| `ECONNRESET` on every try | Some networks and NSE servers drop Node's connection style but allow `curl`. With the default `NSE_TRANSPORT=auto` the app already retries with `curl` and shows `probe.transport: "curl"` when it did. Force it with `NSE_TRANSPORT=curl npm start`. |
| `HTTP 403` | NSE refused the request. This is common from cloud, VPN and data-centre IPs. Use a normal home or office connection. |
| `probe.ok: true` but `status` shows failed sources | NSE is reachable but changed one endpoint. The failing source names are listed under `status`. |

Behind a company proxy? With Node 22.21 or newer start with `NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://proxy:port npm start`.
`/api/health` lists which proxy and certificate variables the server can see (`proxyEnv`) and the Node version (`node`).

## Deploy

**Any Linux server (recommended: a small VPS in India)**

```bash
npm ci && npm run build
PORT=3000 npm start            # or run under pm2 / systemd
# pm2: npx pm2 start npm --name market-pulse -- start
```

Put Nginx or Caddy in front for HTTPS. The app is one Node process; the cache lives in its memory, so run a single
instance (or accept one NSE fetch per instance).

**Docker**

```bash
docker build -t market-pulse .
docker run -d -p 3000:3000 --env DATA_MODE=auto --name market-pulse market-pulse
```

To change the browser refresh interval in Docker, set `NEXT_PUBLIC_REFRESH_SECONDS` before `npm run build` (for example as an `ENV` line in the build stage).

**Vercel / serverless**: it builds and runs, but NSE frequently blocks those IPs, and each cold start has an empty cache. Expect sample-data fallback there; use a VPS for live data.

## Test without NSE

A mock NSE server (`scripts/mock-nse.mjs`) imitates NSE's JSON, its session cookie and the bhavcopy files:

```bash
npm run mock:nse               # terminal 1, port 4010
npm run dev:mock               # terminal 2, app on :3000 reading the mock
```

## What has been tested

- `npm run build` and type checks pass (Next.js 16.4, React 19.2, TypeScript 5.9).
- The full live pipeline (cookie session, every endpoint above, bhavcopy history, signals, caching, sample fallback when NSE is unreachable) was tested **against the mock server only**.
- Charts (Dec 8 2026): all five chart sources, the IST timestamp conversion, 1/5/15/30-minute grouping, source fallbacks (WIPRO and INDIA VIX in the mock), sample fallback, `DATA_MODE=live` 503 and unknown-symbol 404 were tested against the mock server only.
- Prediction (Dec 9 2026): build passes; tested in sample mode and against the mock server (which now also serves `ind_close_all` and priced bhavcopy files), including the progressive history load.
- It has **not** yet been run against the real nseindia.com. NSE was not reachable from the build environment. NSE changes its endpoints from time to time; if a source fails, `/api/health` and the status list show which one, and the rest of the dashboard keeps working.

## Project layout

```
app/                 pages: calls, charts, market, signals, big-players, indices, prediction, learn; api/snapshot, api/chart, api/outlook, api/health
components/          Shell (navigation, theme, clock, data badge), UI cards, charts (Recharts)
lib/nse.ts           NSE client: cookies, headers, request queue, retries
lib/bhav.ts          10-session volume and delivery history from bhavcopy files
lib/live.ts          builds one live snapshot from NSE
lib/signals.ts       buying / selling inference and ranking
lib/sample.ts        labelled sample data
lib/snapshot.ts      cache, refresh and fallback logic
lib/chart.ts         intraday chart data from NSE, cache, sample candles
lib/candles.ts       ticks → 1/5/15/30-minute candles
lib/indicators.ts    SMA, EMA, RSI, MACD, ATR, pivots on daily bars
lib/history.ts       daily index and stock history from NSE's archive (background, once a day)
lib/outlook.ts       Prediction tab: scoring, bias, confidence, levels, stock setups
lib/sample-history.ts  labelled sample history for sample mode
components/PriceChart.tsx  line / candle chart with volume and levels
scripts/mock-nse.mjs mock NSE server for offline testing
```

## Limits

- NSE does not publish who is buying or selling during the day. FII and DII figures arrive in the evening; bulk deals at the end of the day.
- The signals describe what has already happened today. The Prediction tab is a rule-based outlook from indicators, not a forecast, and its rules have not been backtested.
- Exchange holidays are not modelled in the clock.
- Data from NSE's website can lag; check anything that matters with your broker. Not a SEBI-registered adviser.
