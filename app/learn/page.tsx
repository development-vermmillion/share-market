import { Card, Note } from "@/components/ui";

const TERMS: [string, string][] = [
  ["BUY / SELL / WAIT (indices)", "Five clues are scored: today's move (±1 or ±2 if over 0.8%), position in the day's range (top 30% +1, bottom 30% −1), breadth (65%+ of member stocks rising +1, 65%+ falling −1), heavy-volume buying vs selling inside the index (at least 3 more stocks on one side ±1) and put-call ratio (½ point). Total +2.5 or more = BUY, −2.5 or less = SELL, otherwise WAIT."],
  ["BUY / SELL / WAIT (stocks)", "BUY when the stock's volume-based signal reads Buying, SELL when it reads Selling, WAIT otherwise. SELL means: if you hold it, consider exiting; if you don't, avoid buying it today."],
  ["Entry, stop-loss, target", "Entry is the current price. Stop-loss sits just beyond today's low (BUY) or high (SELL), kept between 0.7% and 3% away for stocks and 0.4% to 1.5% for indices. Target is twice that distance (1 : 2 risk to reward). These are simple rules, not predictions."],
  ["Prediction (Bullish / Neutral / Bearish)", "A rule-based outlook for the next 1 to 5 sessions. Trend (20- and 50-day averages), momentum (RSI, MACD), today's call, breadth and FII flows add or remove points; +2 or more is Bullish, −2 or less is Bearish. India VIX and recent swings set the likely range and can lower confidence. It is not a forecast: the rules are often wrong, and news can override them."],
  ["What changed", "Each refresh is compared with the previous one on this device. When an index, a top-3 stock or a watchlist stock flips (for example WAIT → BUY), a yellow note shows it for 30 minutes."],
  ["Buying / Selling signal", "Our reading of public data that a stock is seeing unusually heavy buying or selling today. It is an inference from volume and price, not a record of who traded, and it cannot tell big investors from many small ones."],
  ["Confidence dots", "1 dot: a few clues agree, or volume is below normal. 2 dots: several clues agree on above-normal volume. 3 dots: most of the checks (volume, price, day range, delivery, orders, futures) point the same way."],
  ["Volume ×", "Shares traded so far today compared with what this stock usually trades by this time of day (10-session average). 2× means twice the usual."],
  ["Day range", "The marker shows where the price sits between today's low (left) and high (right). Near the high usually means buyers are in control."],
  ["Delivery %", "The share of traded shares that were actually delivered instead of squared off the same day. High delivery suggests investors, not day traders. NSE publishes it after the close, so during the day the app uses the last session's figure and says so."],
  ["Order book", "Buy and sell orders waiting at the exchange, used only while the market is open. A weak clue: large orders can be placed and cancelled at will, so it never decides a signal on its own."],
  ["Open interest (OI)", "The number of open futures contracts. Price up + OI up = long build-up (new buyers). Price down + OI up = short build-up (new sellers)."],
  ["FII and DII", "Foreign institutional investors and domestic institutions (mutual funds, insurers). NSE posts their net buying or selling in the evening."],
  ["Bulk and block deals", "Very large trades that NSE reports with the client's name: bulk is over 0.5% of a company's shares in a day; block is a single trade of ₹10 crore or more."],
  ["Put-call ratio (PCR)", "Open put contracts divided by open call contracts. Above about 1.1 is usually read as support; below about 0.8 as a ceiling."],
  ["Call wall / put wall", "The strike prices with the most open calls (often acts as resistance) and the most open puts (often acts as support)."],
  ["Index contribution", "How many points a stock added or removed from the index today, based on its weight in the index and its move."],
];

export default function Learn() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">How to read this dashboard</h1>
        <p className="mt-1 max-w-3xl text-muted">Plain-language meanings of every number on the screens.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {TERMS.map(([t, d]) => (
          <Card key={t} title={t}><p className="text-sm text-ink">{d}</p></Card>
        ))}
      </div>
      <Note>
        Most of this dashboard shows what has already happened today. The Prediction tab gives a rule-based outlook, not a price forecast, and nothing here places orders. Data comes from NSE&apos;s
        public website, which can lag or change; check anything that matters with your broker. Most people who trade actively lose money.
      </Note>
    </div>
  );
}
