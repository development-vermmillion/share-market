// Mock NSE server for testing the live data pipeline offline.
// It mimics the shape of NSE's public JSON (as documented by open-source NSE clients),
// requires the session cookie its home page sets, and serves bhavcopy CSVs.
// Usage: node scripts/mock-nse.mjs  (port 4010), then run the app with
//        NSE_BASE_URL=http://localhost:4010 NSE_ARCHIVE_URL=http://localhost:4010
import http from "node:http";
import zlib from "node:zlib";

const SYMS = ["RELIANCE", "HDFCBANK", "ICICIBANK", "INFY", "TCS", "SBIN", "AXISBANK", "KOTAKBANK", "ITC", "LT", "TATASTEEL", "WIPRO", "HCLTECH", "BAJFINANCE", "PNB", "CANBK", "BANKBARODA", "TECHM", "MARUTI", "SUNPHARMA"];
let seed = 7;
const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const rows = SYMS.map((s, i) => {
  const prev = 200 + r() * 3000, pct = (r() - 0.45) * 5, last = prev * (1 + pct / 100);
  const avgQ = 2e6 + r() * 8e6, rel = i === 0 ? 3.1 : i === 5 ? 2.6 : 0.6 + r() * 1.6;
  return { s, prev, pct, last, high: Math.max(prev, last) * 1.004, low: Math.min(prev, last) * 0.996, q: Math.round(avgQ * rel), avgQ, ffmc: 1e6 / (i + 2) };
});
const stockRow = (x) => ({ symbol: x.s, priority: 0, open: x.prev, dayHigh: +x.high.toFixed(2), dayLow: +x.low.toFixed(2), lastPrice: +x.last.toFixed(2), previousClose: +x.prev.toFixed(2), change: +(x.last - x.prev).toFixed(2), pChange: +x.pct.toFixed(2), totalTradedVolume: x.q, totalTradedValue: x.q * x.last, ffmc: x.ffmc, yearHigh: x.high * 1.3, yearLow: x.low * 0.7 });
const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const nseDate = (d = new Date(Date.now() + 5.5 * 3600e3)) => `${String(d.getUTCDate()).padStart(2, "0")}-${MON[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
const indexPayload = (name, list) => ({ name, timestamp: `${process.env.MOCK_DATE || nseDate()} 15:30:00`, data: [{ symbol: name, priority: 1, lastPrice: 25000 }, ...list.map(stockRow)] });

const routes = {
  "/api/allIndices": () => ({ data: ["NIFTY 50", "NIFTY BANK", "NIFTY FINANCIAL SERVICES", "NIFTY IT", "NIFTY MIDCAP SELECT", "NIFTY AUTO", "NIFTY METAL", "INDIA VIX"].map((index, i) => ({ index, last: 20000 + i * 1000, variation: 50 - i * 20, percentChange: 0.4 - i * 0.15, open: 20000, high: 20100 + i * 1000, low: 19900 + i * 1000, previousClose: 19950 + i * 1000, advances: "30", declines: "20", unchanged: "0" })) }),
  "/api/equity-stockIndices": (q) => {
    const n = q.get("index");
    const pick = n === "NIFTY BANK" ? rows.filter((x) => ["HDFCBANK", "ICICIBANK", "SBIN", "AXISBANK", "KOTAKBANK", "PNB", "CANBK", "BANKBARODA"].includes(x.s)) : n === "NIFTY IT" ? rows.filter((x) => ["INFY", "TCS", "WIPRO", "HCLTECH", "TECHM"].includes(x.s)) : rows;
    return indexPayload(n, pick);
  },
  "/api/fiidiiTradeReact": () => [{ category: "DII **", date: "05-Dec-2026", buyValue: "12,345.67", sellValue: "10,111.11", netValue: "2,234.56" }, { category: "FII/FPI *", date: "05-Dec-2026", buyValue: "11,000.00", sellValue: "12,500.50", netValue: "-1,500.50" }],
  "/api/snapshot-capital-market-largedeal": () => ({ BULK_DEALS_DATA: [{ date: "05-Dec-2026", symbol: "PNB", name: "Punjab National Bank", clientName: "MOCK FUND LTD", buySell: "BUY", qty: "1250000", watp: "121.40" }], BLOCK_DEALS_DATA: [{ date: "05-Dec-2026", symbol: "INFY", clientName: "MOCK CAPITAL", buySell: "SELL", qty: "90000", watp: "1555" }], SHORT_DEALS_DATA: [] }),
  "/api/option-chain-indices": (q) => ({ records: { expiryDates: ["09-Dec-2026", "16-Dec-2026"], underlyingValue: 25900, data: [25700, 25800, 25900, 26000, 26100].flatMap((k, i) => [{ strikePrice: k, expiryDate: "09-Dec-2026", CE: { openInterest: 1000 + i * 900 }, PE: { openInterest: 5000 - i * 1000 } }, { strikePrice: k, expiryDate: "16-Dec-2026", CE: { openInterest: 1 }, PE: { openInterest: 1 } }]) } }),
  "/api/quote-equity": (q) => { const x = rows.find((y) => y.s === q.get("symbol")); const t = x.pct / 4; return { marketDeptOrderBook: { totalBuyQuantity: Math.round(5e5 * (1 + t)), totalSellQuantity: Math.round(5e5 * (1 - t)) }, securityWiseDP: { deliveryToTradedQuantity: x.pct > 1 ? 62.5 : 31.2, secWiseDelPosDate: `${process.env.MOCK_DEL_DATE || nseDate()} EOD` } }; },
  "/api/quote-derivative": (q) => { const x = rows.find((y) => y.s === q.get("symbol")); return { stocks: [{ metadata: { instrumentType: "Stock Options" } }, { metadata: { instrumentType: "Stock Futures" }, marketDeptOrderBook: { tradeInfo: { openInterest: 1000, changeinOpenInterest: 50, pchangeinOpenInterest: +(x.pct * 2).toFixed(2) } } }] }; },
};

// ---- Intraday chart data ----
// Session for the charts: today 9:15 IST up to now (or 15:30), or the previous weekday before the open / at weekends.
function session() {
  const IST = 19800;
  let ist = Math.floor(Date.now() / 1000) + IST, sec = ist % 86400, day = ist - sec;
  const wd = () => new Date(day * 1000).getUTCDay();
  if (wd() === 0 || wd() === 6 || sec < 555 * 60) { do day -= 86400; while (wd() === 0 || wd() === 6); sec = 86400; }
  const mins = Math.max(1, Math.floor((Math.min(sec, 930 * 60) - 555 * 60) / 60));
  return { startIst: day + 555 * 60, startUtc: day + 555 * 60 - IST, mins };
}
function path(name, base, everySec, end = base) {
  let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) | 0;
  let sd = Math.abs(h) || 1; const rr = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  const { mins } = session(), n = Math.floor((mins * 60) / everySec);
  // Random walk bent so it starts at base (previous close) and ends at end (the snapshot's last price), like real data would.
  const w = [0]; for (let i = 1; i <= n; i++) w.push(w[i - 1] + (rr() - 0.5) * 0.0016);
  return w.map((x, i) => [i * everySec, +(base * Math.exp(x + (Math.log(end / base) - w[n]) * (i / Math.max(1, n)))).toFixed(2)]);
}
const idxBase = (n) => 20000 + ["NIFTY 50", "NIFTY BANK", "NIFTY FINANCIAL SERVICES", "NIFTY IT", "NIFTY MIDCAP SELECT", "NIFTY AUTO", "NIFTY METAL", "INDIA VIX"].indexOf(n) * 1000;
// NSE's tick feeds use "IST written as UTC" millisecond timestamps; the mock does the same to test the conversion.
const ticksIst = (name, base, end) => { const { startIst } = session(); return path(name, base, 20, end).map(([o, p]) => [(startIst + o) * 1000, p, "NM"]); };
const stockOf = (sym) => rows.find((y) => y.s === sym.replace(/-EQ$|EQN$/, ""));

Object.assign(routes, {
  // Index chart, newer API. INDIA VIX fails here to exercise the fallback below.
  "/api/NextApi/apiClient": (q) => {
    const t = q.get("type");
    if (q.get("functionName") !== "getGraphChart" || t === "INDIA VIX" || idxBase(t) < 20000) return { data: {} };
    return { data: { identifier: t, name: t, grapthData: ticksIst(t, idxBase(t) - 50, idxBase(t)), closePrice: idxBase(t) - 50 } };
  },
  // Stock ticks (no volume)
  "/api/NextApi/apiClient/GetQuoteApi": (q) => {
    const x = stockOf(q.get("symbol") || "");
    return x ? { identifier: x.s + "EQN", name: x.s, grapthData: ticksIst(x.s, x.prev, x.last), closePrice: x.prev } : {};
  },
  // Older chart endpoint for both
  "/api/chart-databyindex": (q) => {
    const id = q.get("index") || "";
    if (q.get("indices") === "true") return idxBase(id) >= 20000 ? { identifier: id, grapthData: ticksIst(id, idxBase(id) - 50, idxBase(id)) } : {};
    const x = stockOf(id);
    return x ? { identifier: id, grapthData: ticksIst(x.s, x.prev, x.last) } : {};
  },
  // charting.nseindia.com: symbol lookup and 1-minute OHLC with volume (real UTC seconds). WIPRO is "missing" to test the fallback.
  "/v1/exchanges/symbolsDynamic": (q) => {
    const x = stockOf((q.get("symbol") || "").toUpperCase());
    return x && x.s !== "WIPRO" ? [{ symbol: x.s + "-EQ", scripcode: String(1000 + rows.indexOf(x)), segment: "EQ" }] : [];
  },
  "/v1/charts/symbolHistoricalData": (q) => {
    // MOCK_B64_ONLY imitates the newer charting site: plain tokens answer an empty list.
    const tok = q.get("token") || "";
    const plain = /^\d+$/.test(tok);
    if (process.env.MOCK_B64_ONLY && plain) return { status: true, data: [] };
    const code = plain ? Number(tok) : Number(Buffer.from(tok, "base64").toString().split("-")[0]);
    const x = rows[code - 1000];
    if (!x) return { status: false, data: [] };
    const { startUtc } = session();
    const ticks = path(x.s, x.prev, 10, x.last), data = [];
    for (let i = 0; i + 6 <= ticks.length; i += 6) {
      const w = ticks.slice(i, i + 6).map((t) => t[1]);
      data.push({ time: startUtc + (i / 6) * 60, open: w[0], high: Math.max(...w), low: Math.min(...w), close: w[5], volume: Math.round(x.avgQ / 375 * (0.4 + ((i * 7919) % 100) / 60)) });
    }
    return { status: true, data };
  },
});

// Daily closes for the history files: each symbol trends gently, ending near its previous close.
function dayCloseOf(key, base, ddmmyyyy) {
  const t = Date.UTC(+ddmmyyyy.slice(4), +ddmmyyyy.slice(2, 4) - 1, +ddmmyyyy.slice(0, 2));
  const back = Math.max(0, Math.round((Date.now() - t) / 86400e3));
  let h = 0; for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) | 0;
  const trend = ((Math.abs(h) % 7) - 3) * 0.0015, wig = Math.sin(back * 1.7 + h) * 0.006;
  return base * Math.exp(-trend * back + wig);
}
function bhav(dd = "04122026") {
  const head = "SYMBOL, SERIES, DATE1, PREV_CLOSE, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, LAST_PRICE, CLOSE_PRICE, AVG_PRICE, TTL_TRD_QNTY, TURNOVER_LACS, NO_OF_TRADES, DELIV_QTY, DELIV_PER";
  return [head, ...rows.map((x) => {
    const c = dayCloseOf(x.s, x.prev, dd), f = (v) => v.toFixed(2);
    return `${x.s}, EQ, 04-Dec-2026, ${f(c * 0.997)}, ${f(c * 0.998)}, ${f(c * 1.008)}, ${f(c * 0.99)}, ${f(c)}, ${f(c)}, ${f(c)}, ${Math.round(x.avgQ)}, 1, 1, 1, 40.5`;
  })].join("\n");
}
function indClose(dd) {
  const head = "Index Name,Index Date,Open Index Value,High Index Value,Low Index Value,Closing Index Value,Points Change,Change(%),Volume,Turnover (Rs. Cr.),P/E,P/B,Div Yield";
  const names = ["Nifty 50", "Nifty Bank", "Nifty Financial Services", "Nifty IT", "Nifty Midcap Select", "India VIX"];
  return [head, ...names.map((n, i) => {
    const c = dayCloseOf(n, 19950 + i * 1000, dd);
    return `${n},${dd.slice(0, 2)}-${dd.slice(2, 4)}-${dd.slice(4)},${(c * 0.998).toFixed(2)},${(c * 1.006).toFixed(2)},${(c * 0.993).toFixed(2)},${c.toFixed(2)},0,0,0,0,0,0,0`;
  })].join("\n");
}

let hits = 0, cookieSeq = 0;
const perSession = new Map();
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  hits++;
  if (process.env.MOCK_RESET_NODE && req.headers.connection) { req.socket.destroy(); return; } // imitates a server that drops Node-style requests
  if (process.env.MOCK_REDIRECT && u.pathname === "/") { res.writeHead(302, { Location: "http://127.0.0.1:4010/" }); return res.end(); }
  if (u.pathname === "/" || u.pathname.startsWith("/market-data")) {
    cookieSeq++;
    res.writeHead(200, { "Content-Type": "text/html", "Set-Cookie": [`nsit=mock${cookieSeq}; Path=/; HttpOnly`, "bm_sv=xyz; Path=/"] });
    return res.end("<html>home</html>");
  }
  if (u.pathname.startsWith("/products/content/")) {
    const m = /sec_bhavdata_full_(\d{8})\.csv/.exec(u.pathname);
    if (m) { res.writeHead(200, { "Content-Type": "text/csv" }); return res.end(bhav(m[1])); }
  }
  const mi = /^\/content\/indices\/ind_close_all_(\d{8})\.csv$/.exec(u.pathname);
  if (mi) { res.writeHead(200, { "Content-Type": "text/csv" }); return res.end(indClose(mi[1])); }
  const fn = routes[u.pathname];
  if (fn) {
    const sid = /nsit=(mock\d+)/.exec(req.headers.cookie || "")?.[1];
    if (!sid) { res.writeHead(401); return res.end("{}"); }
    // MOCK_FLAG_AFTER=N imitates NSE's edge distrusting a session: after N API calls on one cookie, every request
    // carrying that cookie gets its connection reset, until the client fetches the home page for new cookies.
    const used = (perSession.get(sid) ?? 0) + 1;
    perSession.set(sid, used);
    if (process.env.MOCK_FLAG_AFTER && used > Number(process.env.MOCK_FLAG_AFTER)) { req.socket.destroy(); return; }
    // Like NSE, answer compressed when the client accepts it.
    const body = JSON.stringify(fn(u.searchParams));
    if (/gzip/.test(req.headers["accept-encoding"] || "")) {
      res.writeHead(200, { "Content-Type": "application/json", "Content-Encoding": "gzip" });
      return res.end(zlib.gzipSync(body));
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(body);
  }
  res.writeHead(404); res.end("not found");
}).listen(4010, () => console.log("mock NSE on :4010"));
