import { indexCall } from "./advice";
import { SECTIONS } from "./config";
import { atr, change, dailyVol, macd, pivots, priorRange, rsi, sma, type Bar } from "./indicators";
import type { Confidence, DataMode, IndexRow, Snapshot, StockSignal } from "./types";

/**
 * Prediction tab: a rule-based outlook for the next 1–5 sessions.
 *
 * It scores the same kind of evidence a chart reader would look at — trend (moving averages), momentum (RSI, MACD),
 * today's call from the existing signals, breadth (how many stocks are in up-trends) and institutional flows — and
 * turns the total into Bullish / Neutral / Bearish with a confidence level. Volatility (India VIX, recent swings) sets
 * the expected range and lowers confidence when markets are jumpy.
 *
 * It is an indicator-driven outlook, not a forecast: the same rules are wrong often, and news can override any of it.
 */

export type Bias = "Bullish" | "Neutral" | "Bearish";
export type HistState = "ok" | "partial" | "loading" | "unavailable" | "sample";

export interface HistoryInput {
  /** Daily bars per index name, oldest first, up to the last completed session before today. */
  indices: Record<string, Bar[]>;
  /** Daily bars per stock symbol, oldest first. */
  stocks: Record<string, Bar[]>;
  status: { indices: HistState; stocks: HistState; loaded: number; target: number; note?: string };
}

export interface Factor {
  name: string;
  reading: string;
  /** Points this factor adds (+) or removes (−). 0 = neutral or not available. */
  pts: number;
  /** false = data missing, shown greyed out. */
  available: boolean;
  /** Short phrase for the summary sentence. */
  tag: string;
}

export interface Level {
  value: number;
  label: string;
}

export interface IndexOutlook {
  name: string;
  short: string;
  last: number | null;
  pct: number | null;
  bias: Bias;
  confidence: Confidence;
  score: number;
  /** Share (0–1) of scored evidence that agrees with the bias. */
  agreement: number;
  summary: string;
  factors: Factor[];
  supports: Level[];
  resistances: Level[];
  range: { low: number; high: number; basis: string } | null;
  scenarios: string[];
  ind: { rsi: number | null; macdHist: number | null; sma20: number | null; sma50: number | null; atr: number | null; chg5: number | null; chg20: number | null; sessions: number };
  /** Last 60 sessions for the small chart. */
  series: { d: string; c: number; sma20: number | null; sma50: number | null }[];
}

export interface StockSetup {
  s: string;
  last: number;
  pct: number;
  score: number;
  reasons: string[];
  rsi: number | null;
  vs20: number | null;
  chg5: number | null;
  support: number | null;
  resistance: number | null;
}

export interface Outlook {
  generated: string;
  mode: DataMode;
  horizon: string;
  history: HistoryInput["status"];
  market: {
    vix: { last: number; pct: number; level: "calm" | "normal" | "elevated" | "high" } | null;
    fiiNet: number | null;
    diiNet: number | null;
    /** Share of stocks (with history) trading above their 20-day average. */
    above20: { share: number; of: number } | null;
  };
  indices: IndexOutlook[];
  strongest: StockSetup[];
  weakest: StockSetup[];
  stocksBasis: "history" | "today";
  notes: string[];
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const fmtLvl = (v: number) => (v >= 1000 ? Math.round(v).toLocaleString("en-IN") : v.toLocaleString("en-IN", { maximumFractionDigits: 2 }));
const pctTxt = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}%`;

/** Today's date in India, YYYY-MM-DD. */
export function istToday(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** Has a session traded today (IST weekday, after 9:15)? Exchange holidays are caught by the duplicate check below. */
export function tradedToday(d = new Date()) {
  const ist = new Date(d.getTime() + 19800_000);
  const wd = ist.getUTCDay(), mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return wd !== 0 && wd !== 6 && mins >= 9 * 60 + 15;
}

/**
 * History files end at the last completed session; the snapshot carries today. Add today's bar when the market has
 * traded today and the snapshot isn't simply repeating the last session (a holiday).
 */
export function withToday(bars: Bar[], row: { last: number; prev?: number | null; open?: number | null; high?: number | null; low?: number | null } | undefined, now = new Date()): Bar[] {
  if (!row || !row.last) return bars;
  const today = istToday(now);
  const base = bars.length && bars[bars.length - 1].d === today ? bars.slice(0, -1) : bars;
  if (!tradedToday(now)) return bars;
  const lastBar = base[base.length - 1];
  if (lastBar && Math.abs(lastBar.c - row.last) / row.last < 1e-5 && (row.prev == null || base.length < 2 || Math.abs(base[base.length - 2].c - row.prev) / row.prev < 1e-4)) return base;
  const o = row.open ?? row.prev ?? row.last;
  return [...base, { d: today, o, h: Math.max(row.high ?? row.last, o, row.last), l: Math.min(row.low ?? row.last, o, row.last), c: row.last }];
}

function vixLevel(v: number) {
  return v < 12 ? "calm" : v < 16 ? "normal" : v < 20 ? "elevated" : "high";
}

const down = (c: Confidence): Confidence => (c === "High" ? "Medium" : "Low");

/* ---------------- indices ---------------- */

function indexOutlook(
  name: string, short: string, ix: IndexRow | undefined, members: StockSignal[], snap: Snapshot,
  barsIn: Bar[], stockBars: Record<string, Bar[]>, vix: Outlook["market"]["vix"], fiiNet: number | null,
): IndexOutlook {
  const bars = withToday(barsIn, ix ?? undefined);
  const c = bars.map((b) => b.c);
  const last = ix?.last ?? (c.length ? c[c.length - 1] : null);
  const n = c.length;
  const s20 = sma(c, 20), s50 = sma(c, 50), s20prev = sma(c, 20, n - 5);
  const rs = rsi(c), md = macd(c), at = atr(bars), vol = dailyVol(c, 20);
  const chg5 = change(c, 5), chg20 = change(c, 20);
  const factors: Factor[] = [];
  const add = (name: string, reading: string, pts: number, available = true, tag = "") => factors.push({ name, reading, pts, available, tag: tag || lowerFirst(reading) });

  // 1. Trend: price vs 20-day average, 20-day vs 50-day (or the 20-day's slope when 50 sessions aren't loaded).
  if (s20 != null && last != null) {
    const gap = (last / s20 - 1) * 100;
    let pts = last > s20 ? 1 : -1;
    const bits = [`${Math.abs(gap).toFixed(1)}% ${gap >= 0 ? "above" : "below"} its 20-day average`];
    if (s50 != null) {
      pts += s20 > s50 ? 1 : -1;
      bits.push(`20-day average ${s20 > s50 ? "above" : "below"} the 50-day`);
    } else if (s20prev != null) {
      const up = s20 > s20prev;
      pts += up ? 0.5 : -0.5;
      bits.push(`20-day average ${up ? "rising" : "falling"}`);
    }
    const tag = pts >= 1.5 ? "in an up-trend (above its 20- and 50-day averages)" : pts <= -1.5 ? "in a down-trend (below its 20- and 50-day averages)" : `${gap >= 0 ? "above" : "below"} its 20-day average`;
    add("Trend", cap(bits.join(", ")), pts, true, tag);
  } else add("Trend", "Needs 20 sessions of history", 0, false);

  // 2. Momentum: RSI(14). Very high or low readings count less, because stretched markets often pause or snap back.
  if (rs != null) {
    const v = Math.round(rs);
    const [pts, txt] =
      rs >= 75 ? [0.25, `RSI ${v}: overbought, a pause or pullback is common from here`]
      : rs >= 60 ? [1, `RSI ${v}: strong upward momentum`]
      : rs > 55 ? [0.5, `RSI ${v}: mild upward momentum`]
      : rs >= 45 ? [0, `RSI ${v}: neutral`]
      : rs > 40 ? [-0.5, `RSI ${v}: mild downward momentum`]
      : rs > 25 ? [-1, `RSI ${v}: weak, sellers in control`]
      : [-0.25, `RSI ${v}: oversold, a bounce is common from here`];
    add("Momentum (RSI)", txt, pts, true, txt.replace(":", " shows").replace(/, a .*$/, ""));
  } else add("Momentum (RSI)", "Needs 15 sessions of history", 0, false);

  // 3. MACD histogram: sign and whether it is growing.
  if (md) {
    const rising = md.hist > md.prevHist;
    const cross = Math.sign(md.hist) !== Math.sign(md.prevHist);
    const pts = md.hist > 0 ? (rising ? 1 : 0.5) : rising ? -0.5 : -1;
    const txt = cross
      ? `MACD just crossed ${md.hist > 0 ? "above" : "below"} its signal line`
      : `MACD ${md.hist > 0 ? "above" : "below"} its signal line, gap ${rising === md.hist > 0 ? "widening" : "narrowing"}`;
    add("MACD", txt, pts, true, `MACD ${md.hist > 0 ? "positive" : "negative"}${cross ? " after a fresh crossover" : rising === md.hist > 0 ? " and strengthening" : " (easing)"}`);
  } else add("MACD", "Needs 35 sessions of history", 0, false);

  // 4. Today's call from the existing signals (move, range position, breadth, volume-backed buying, PCR).
  const call = indexCall(ix, members, snap.oc[name]);
  add(
    "Today's signals",
    call.action === "WAIT" ? "WAIT: no clear direction today" : `${call.action} (${call.confidence.toLowerCase()} confidence): ${call.why.replace(/\.$/, "")}`,
    call.action === "BUY" ? (call.confidence === "High" ? 1.5 : 1) : call.action === "SELL" ? (call.confidence === "High" ? -1.5 : -1) : 0,
    true,
    call.action === "WAIT" ? "no clear signal today" : `today's signal is ${call.action}`,
  );

  // 5. Breadth: how many member stocks are above their own 20-day average.
  const withH = members.map((m) => ({ m, b: withToday(stockBars[m.s] ?? [], m) })).filter((x) => x.b.length >= 20);
  if (withH.length >= 5) {
    const above = withH.filter((x) => x.m.last > sma(x.b.map((b) => b.c), 20)!).length;
    const share = above / withH.length;
    add("Breadth", `${above} of ${withH.length} stocks above their 20-day average`, share >= 0.65 ? 1 : share >= 0.55 ? 0.5 : share <= 0.35 ? -1 : share <= 0.45 ? -0.5 : 0, true, `${above} of ${withH.length} stocks in up-trends`);
  } else if ((ix?.adv ?? 0) + (ix?.dec ?? 0) >= 5) {
    const a = ix!.adv ?? 0, d = ix!.dec ?? 0, share = a / (a + d);
    add("Breadth", `Today ${a} rising, ${d} falling (member history not loaded yet)`, share >= 0.65 ? 0.5 : share <= 0.35 ? -0.5 : 0, true, `${a} of ${a + d} stocks rising today`);
  } else add("Breadth", "Not available", 0, false);

  // 6. Institutional flows (market-wide): foreign investors' net cash-market buying or selling.
  if (fiiNet != null) {
    const pts = fiiNet >= 1000 ? 0.5 : fiiNet <= -1000 ? -0.5 : 0;
    add("FII flows", `Foreign investors net ${fiiNet >= 0 ? "bought" : "sold"} ₹${Math.abs(Math.round(fiiNet)).toLocaleString("en-IN")} cr${pts ? "" : " (small)"}`, pts, true, `foreign investors ${fiiNet >= 0 ? "buying" : "selling"}`);
  } else add("FII flows", "Not available", 0, false);

  // Score → bias and confidence
  const score = factors.reduce((a, f) => a + f.pts, 0);
  const bias: Bias = score >= 2 ? "Bullish" : score <= -2 ? "Bearish" : "Neutral";
  const total = factors.reduce((a, f) => a + Math.abs(f.pts), 0);
  const agreeSum = factors.reduce((a, f) => a + (bias === "Bullish" ? Math.max(0, f.pts) : bias === "Bearish" ? Math.max(0, -f.pts) : 0), 0);
  const agreement = bias === "Neutral" ? (total ? 1 - Math.abs(score) / total : 1) : total ? agreeSum / total : 0;
  let confidence: Confidence =
    bias === "Neutral" ? (Math.abs(score) <= 1 ? "Medium" : "Low")
    : Math.abs(score) >= 4.5 && agreement >= 0.75 ? "High"
    : Math.abs(score) >= 3 && agreement >= 0.6 ? "Medium" : "Low";
  const reasonsDown: string[] = [];
  if (vix && (vix.level === "high" || vix.pct >= 8)) {
    confidence = down(confidence);
    reasonsDown.push(vix.level === "high" ? "India VIX is high" : "India VIX jumped today");
  }
  if (n < 20) { confidence = "Low"; reasonsDown.push("price history is short"); }
  else if (n < 50 && confidence === "High") { confidence = "Medium"; reasonsDown.push("fewer than 50 sessions loaded"); }

  // Levels
  const cands: Level[] = [];
  const lastBar = bars[bars.length - 1];
  if (lastBar) {
    const pv = pivots(lastBar.h, lastBar.l, lastBar.c);
    cands.push({ value: pv.s1, label: "Pivot S1" }, { value: pv.s2, label: "Pivot S2" }, { value: pv.r1, label: "Pivot R1" }, { value: pv.r2, label: "Pivot R2" });
  }
  if (s20 != null) cands.push({ value: s20, label: "20-day average" });
  if (s50 != null) cands.push({ value: s50, label: "50-day average" });
  const pr = priorRange(bars, 20);
  if (pr) cands.push({ value: pr.high, label: "20-day high" }, { value: pr.low, label: "20-day low" });
  const o = snap.oc[name];
  if (o?.maxCE) cands.push({ value: o.maxCE, label: "Call wall (options)" });
  if (o?.maxPE) cands.push({ value: o.maxPE, label: "Put wall (options)" });
  if (ix?.high != null && ix?.low != null) cands.push({ value: ix.high, label: "Today's high" }, { value: ix.low, label: "Today's low" });
  const pick = (above: boolean) => {
    if (last == null) return [];
    const l = cands.filter((x) => (above ? x.value > last * 1.0005 : x.value < last * 0.9995)).sort((a, b) => (above ? a.value - b.value : b.value - a.value));
    const out: Level[] = [];
    for (const x of l) {
      const near = out.find((y) => Math.abs(y.value - x.value) / last < 0.0025);
      if (near) { if (!near.label.includes(x.label)) near.label += ` · ${x.label}`; continue; }
      out.push({ ...x });
      if (out.length === 3) break;
    }
    return out.map((x) => ({ ...x, value: last >= 1000 ? Math.round(x.value) : Math.round(x.value * 100) / 100 }));
  };
  const supports = pick(false), resistances = pick(true);

  // Expected range over 5 sessions: about one standard deviation of recent daily swings × √5 (≈ 2 weeks in 3 land inside).
  let range: IndexOutlook["range"] = null;
  if (last != null) {
    const dv = vol ?? (vix ? vix.last / Math.sqrt(252) : null);
    if (dv != null) {
      const band = last * (dv / 100) * Math.sqrt(5);
      range = { low: Math.round(last - band), high: Math.round(last + band), basis: vol != null ? "swings of the last 20 sessions" : "India VIX (history not loaded)" };
    }
  }

  const S1 = supports[0], R1 = resistances[0];
  const scenarios: string[] = [];
  if (R1) scenarios.push(`Above ${fmtLvl(R1.value)} (${R1.label.split(" · ")[0].replace(" (options)", "")}): ${bias === "Bearish" ? "the bearish view is wrong; next hurdle" : bias === "Bullish" ? "the up-move is confirmed; next hurdle" : "a break out of the range upwards; next hurdle"} ${resistances[1] ? fmtLvl(resistances[1].value) : "the recent high"}.`);
  if (S1) scenarios.push(`Below ${fmtLvl(S1.value)} (${S1.label.split(" · ")[0].replace(" (options)", "")}): ${bias === "Bullish" ? "the bullish view is wrong; next support" : bias === "Bearish" ? "the fall is confirmed; next support" : "a break out of the range downwards; next support"} ${supports[1] ? fmtLvl(supports[1].value) : "the recent low"}.`);
  if (range) scenarios.push(`Likely range for the week: about ${fmtLvl(range.low)}–${fmtLvl(range.high)}, based on ${range.basis}.`);

  const top = factors.filter((f) => (bias === "Bearish" ? f.pts < 0 : bias === "Bullish" ? f.pts > 0 : f.pts !== 0)).sort((a, b) => Math.abs(b.pts) - Math.abs(a.pts)).slice(0, 2).map((f) => f.tag);
  const strongest = (sign: number) => factors.filter((f) => f.pts * sign > 0).sort((a, b) => Math.abs(b.pts) - Math.abs(a.pts))[0]?.tag;
  const pos = strongest(1), neg = strongest(-1);
  const mixed = pos && neg ? (score >= 0 ? `${pos}, but ${neg}` : `${neg}, but ${pos}`) : pos ?? neg ?? "";
  const lean = score >= 1 ? ", with a slight upward lean" : score <= -1 ? ", with a slight downward lean" : "";
  const summary =
    (bias === "Neutral"
      ? `${short} looks range-bound for the next few sessions${lean}. The clues are mixed${mixed ? `: ${mixed}` : ""}.`
      : `${short} leans ${bias.toLowerCase()} for the next few sessions: ${top.join(", and ")}.`) +
    (bias === "Bullish" && S1 ? ` The view holds while it stays above ${fmtLvl(S1.value)}.` : "") +
    (bias === "Bearish" && R1 ? ` The view holds while it stays below ${fmtLvl(R1.value)}.` : "") +
    (reasonsDown.length ? ` Confidence lowered: ${reasonsDown.join(", ")}.` : "");

  const series = bars.slice(-60).map((b, i, arr) => {
    const k = bars.length - arr.length + i + 1;
    return { d: b.d, c: b.c, sma20: sma(c, 20, k), sma50: sma(c, 50, k) };
  });

  return {
    name, short, last, pct: ix?.pct ?? null, bias, confidence, score: r1(score), agreement: Math.round(agreement * 100) / 100, summary,
    factors, supports, resistances, range, scenarios,
    ind: { rsi: rs == null ? null : r1(rs), macdHist: md ? md.hist : null, sma20: s20, sma50: s50, atr: at, chg5, chg20, sessions: n },
    series,
  };
}

/* ---------------- stocks ---------------- */

function stockSetup(x: StockSignal, barsIn: Bar[] | undefined): StockSetup | null {
  const bars = withToday(barsIn ?? [], x);
  const c = bars.map((b) => b.c);
  const reasons: [number, string][] = [];
  const sig = x.sig.side === "buy" ? (x.sig.confidence === "High" ? 1.5 : 1) : x.sig.side === "sell" ? (x.sig.confidence === "High" ? -1.5 : -1) : 0;
  if (sig) reasons.push([sig, `Today: ${x.sig.side === "buy" ? "volume-backed buying" : "volume-backed selling"} (${x.sig.confidence.toLowerCase()} confidence)`]);
  if (c.length < 21) {
    return { s: x.s, last: x.last, pct: x.pct, score: r1(sig + x.sig.score * 0.25), reasons: reasons.map(([, t]) => t), rsi: null, vs20: null, chg5: null, support: null, resistance: null };
  }
  const s20 = sma(c, 20)!, s10 = sma(c, 10)!, rs = rsi(c), c5 = change(c, 5), pr = priorRange(bars, 20);
  const vs20 = (x.last / s20 - 1) * 100;
  reasons.push([x.last > s20 ? 1 : -1, `${Math.abs(vs20).toFixed(1)}% ${vs20 >= 0 ? "above" : "below"} its 20-day average`]);
  if (Math.abs(s10 / s20 - 1) > 0.002) reasons.push([s10 > s20 ? 0.5 : -0.5, `short-term average ${s10 > s20 ? "above" : "below"} the 20-day`]);
  if (rs != null) {
    const v = Math.round(rs);
    if (rs >= 75) reasons.push([0.25, `RSI ${v}: stretched, may pause`]);
    else if (rs >= 55) reasons.push([1, `RSI ${v}: strong momentum`]);
    else if (rs <= 25) reasons.push([-0.25, `RSI ${v}: oversold, bounce risk`]);
    else if (rs <= 45) reasons.push([-1, `RSI ${v}: weak momentum`]);
  }
  if (pr && x.last > pr.high) reasons.push([1, `broke above its 20-day high (${fmtLvl(pr.high)})`]);
  else if (pr && x.last < pr.low) reasons.push([-1, `broke below its 20-day low (${fmtLvl(pr.low)})`]);
  if (c5 != null && Math.abs(c5) >= 3) reasons.push([c5 > 0 ? 0.5 : -0.5, `${pctTxt(c5)} over 5 sessions`]);
  const score = reasons.reduce((a, [p]) => a + p, 0);
  const lows = bars.slice(-10).map((b) => b.l), highs = bars.slice(-20).map((b) => b.h);
  const support = Math.min(...lows), resistance = Math.max(...highs);
  const dir = Math.sign(score);
  return {
    s: x.s, last: x.last, pct: x.pct, score: r1(score),
    reasons: reasons.filter(([p]) => Math.sign(p) === dir || dir === 0).sort((a, b) => Math.abs(b[0]) - Math.abs(a[0])).map(([, t]) => cap(t)).slice(0, 4),
    rsi: rs == null ? null : r1(rs), vs20: r1(vs20), chg5: c5 == null ? null : r1(c5),
    support: support < x.last ? support : null,
    resistance: resistance > x.last * 1.001 ? resistance : null,
  };
}

/* ---------------- all ---------------- */

export function buildOutlook(snap: Snapshot, hist: HistoryInput): Outlook {
  const vixRow = snap.indices.find((i) => i.name === "INDIA VIX");
  const vix = vixRow ? { last: vixRow.last, pct: vixRow.pct, level: vixLevel(vixRow.last) as "calm" | "normal" | "elevated" | "high" } : null;
  const fii = snap.fiidii.find((f) => /FII|FPI/i.test(f.cat));
  const dii = snap.fiidii.find((f) => /DII/i.test(f.cat));
  const fiiNet = fii ? fii.net : null;

  const indices = SECTIONS.map((s) =>
    indexOutlook(s.name, s.short, snap.indices.find((i) => i.name === s.name), snap.sections[s.name] ?? [], snap, hist.indices[s.name] ?? [], hist.stocks, vix, fiiNet),
  );

  const uni = snap.universe.length ? snap.universe : [...new Map(Object.values(snap.sections).flat().map((x) => [x.s, x])).values()];
  const withHist = uni.filter((x) => (hist.stocks[x.s]?.length ?? 0) >= 20);
  const basis: Outlook["stocksBasis"] = withHist.length >= Math.min(20, uni.length * 0.5) ? "history" : "today";
  const setups = (basis === "history" ? withHist : uni).map((x) => stockSetup(x, basis === "history" ? hist.stocks[x.s] : undefined)).filter((x): x is StockSetup => !!x);
  const strongest = setups.filter((x) => x.score >= (basis === "history" ? 2 : 0.5)).sort((a, b) => b.score - a.score || b.pct - a.pct).slice(0, 6);
  const weakest = setups.filter((x) => x.score <= (basis === "history" ? -2 : -0.5)).sort((a, b) => a.score - b.score || a.pct - b.pct).slice(0, 6);

  let above20: Outlook["market"]["above20"] = null;
  if (withHist.length >= 10) {
    const a = withHist.filter((x) => x.last > sma(withToday(hist.stocks[x.s], x).map((b) => b.c), 20)!).length;
    above20 = { share: a / withHist.length, of: withHist.length };
  }

  const notes: string[] = [];
  if (hist.status.note) notes.push(hist.status.note);
  if (basis === "today") notes.push("Stock setups are ranked on today's signals only until price history has loaded.");

  return {
    generated: new Date().toISOString(),
    mode: snap.mode,
    horizon: "next 1–5 sessions",
    history: hist.status,
    market: { vix, fiiNet, diiNet: dii ? dii.net : null, above20 },
    indices,
    strongest,
    weakest,
    stocksBasis: basis,
    notes,
  };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) && !/^(RSI|MACD|WAIT|BUY|SELL|Foreign|Today)/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
