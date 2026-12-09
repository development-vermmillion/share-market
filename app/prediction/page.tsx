"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Loader2, Minus, TrendingDown, TrendingUp } from "lucide-react";
import { useData } from "@/components/DataProvider";
import { Card, Loading, StatCard } from "@/components/ui";
import { OutlookChart } from "@/components/OutlookChart";
import type { Bias, IndexOutlook, Outlook, StockSetup } from "@/lib/outlook";
import type { Confidence } from "@/lib/types";
import { chartHref, inr, pct, timeIST } from "@/lib/format";

const biasTone: Record<Bias, { pill: string; bar: string; text: string; I: typeof TrendingUp }> = {
  Bullish: { pill: "bg-gain text-white", bar: "bg-gain", text: "text-gain", I: ArrowUpRight },
  Bearish: { pill: "bg-loss text-white", bar: "bg-loss", text: "text-loss", I: ArrowDownRight },
  Neutral: { pill: "bg-surface text-ink ring-1 ring-line", bar: "bg-faint", text: "text-muted", I: Minus },
};
const dots: Record<Confidence, number> = { High: 3, Medium: 2, Low: 1 };
const lvl = (v: number | null | undefined) => (v == null ? "–" : inr(v, v >= 1000 ? 0 : 2));

function BiasBadge({ b, conf, big = false }: { b: Bias; conf: Confidence; big?: boolean }) {
  const t = biasTone[b];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-lg font-bold tracking-wide ${t.pill} ${big ? "px-3.5 py-1.5 text-lg" : "px-2 py-0.5 text-xs"}`}>
      <t.I size={big ? 18 : 13} strokeWidth={2.5} />
      {b.toUpperCase()}
      <span className="inline-flex gap-0.5" aria-label={`${conf} confidence`} title={`${conf} confidence`}>
        {[1, 2, 3].map((i) => (
          <span key={i} className={`h-1.5 w-1.5 rounded-full ${b === "Neutral" ? (i <= dots[conf] ? "bg-ink" : "ring-1 ring-inset ring-faint") : i <= dots[conf] ? "bg-white" : "ring-1 ring-inset ring-white/70"}`} />
        ))}
      </span>
    </span>
  );
}

/** −max … +max bar for one factor's points. */
function Effect({ pts, max = 2 }: { pts: number; max?: number }) {
  const w = Math.min(1, Math.abs(pts) / max) * 50;
  return (
    <div className="flex items-center gap-2">
      <div className="relative h-2 w-24 shrink-0 rounded-full bg-surface ring-1 ring-inset ring-line">
        <span className="absolute inset-y-0 left-1/2 w-px bg-faint" />
        {pts !== 0 && <span className={`absolute top-0 h-2 rounded-full ${pts > 0 ? "left-1/2 bg-gain" : "right-1/2 bg-loss"}`} style={{ width: `${w}%` }} />}
      </div>
      <span className={`num w-9 text-right text-xs font-semibold ${pts > 0 ? "text-gain" : pts < 0 ? "text-loss" : "text-muted"}`}>{pts > 0 ? "+" : pts < 0 ? "−" : ""}{Math.abs(pts)}</span>
    </div>
  );
}

function IndexCard({ o, on, select }: { o: IndexOutlook; on: boolean; select: () => void }) {
  return (
    <button onClick={select} aria-pressed={on}
      className={`card card-hover relative w-full overflow-hidden text-left ${on ? "ring-2 ring-gain" : ""}`}>
      <div className={`absolute inset-y-0 left-0 w-1.5 ${biasTone[o.bias].bar}`} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-lg font-semibold text-strong">{o.short}</div>
          <div className="text-sm text-muted num">{inr(o.last)} <span className={(o.pct ?? 0) >= 0 ? "text-gain" : "text-loss"}>{pct(o.pct)}</span></div>
        </div>
        <BiasBadge b={o.bias} conf={o.confidence} />
      </div>
      <p className="mt-3 line-clamp-3 text-sm text-ink">{o.summary}</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-surface px-2 py-1.5 text-center">
          <div className="text-[11px] text-muted">Support</div>
          <div className="text-sm font-semibold text-gain num">{lvl(o.supports[0]?.value)}</div>
        </div>
        <div className="rounded-lg bg-surface px-2 py-1.5 text-center">
          <div className="text-[11px] text-muted">Resistance</div>
          <div className="text-sm font-semibold text-loss num">{lvl(o.resistances[0]?.value)}</div>
        </div>
      </div>
    </button>
  );
}

function LevelLadder({ o }: { o: IndexOutlook }) {
  const row = (v: number, label: string, cls: string) => (
    <li key={`${label}${v}`} className="flex items-baseline justify-between gap-3 py-1.5">
      <span className="min-w-0 text-xs text-muted">{label}</span>
      <b className={`num text-sm ${cls}`}>{lvl(v)}</b>
    </li>
  );
  return (
    <div>
      <ul className="divide-y divide-line">
        {[...o.resistances].reverse().map((r, i) => row(r.value, `R${o.resistances.length - i} · ${r.label}`, "text-loss"))}
        <li className="flex items-baseline justify-between gap-3 rounded-lg bg-surface px-2 py-2">
          <span className="text-xs font-semibold text-strong">Now</span>
          <b className="num text-base text-strong">{lvl(o.last)}</b>
        </li>
        {o.supports.map((s, i) => row(s.value, `S${i + 1} · ${s.label}`, "text-gain"))}
      </ul>
      {o.range && (
        <p className="mt-3 rounded-lg bg-surface p-2.5 text-xs text-ink">
          <b className="text-strong">Likely range this week:</b> <span className="num">{lvl(o.range.low)}–{lvl(o.range.high)}</span>. About 2 weeks in 3 stay inside a range like this ({o.range.basis}).
        </p>
      )}
    </div>
  );
}

function SetupList({ rows, side, basis }: { rows: StockSetup[]; side: "strong" | "weak"; basis: Outlook["stocksBasis"] }) {
  const up = side === "strong";
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted">No stock has a clear {up ? "strong" : "weak"} setup right now.</p>;
  return (
    <ul className="divide-y divide-line">
      {rows.map((x) => (
        <li key={x.s} className="py-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <Link href={chartHref("stock", x.s)} className="tap -my-2 py-2 font-semibold text-strong hover:text-gain">{x.s}</Link>
              <div className="text-sm text-muted num">₹{inr(x.last)} <span className={x.pct >= 0 ? "text-gain" : "text-loss"}>{pct(x.pct)}</span> today</div>
            </div>
            <div className="text-right">
              <span className={`pill ${up ? "bg-gain-soft text-gain" : "bg-loss-soft text-loss"}`} title="Setup score: points from trend, momentum, breakouts and today's signal">
                Score {x.score > 0 ? "+" : "−"}{Math.abs(x.score)}
              </span>
              {basis === "history" && (
                <div className="mt-1 text-[11px] text-muted num">RSI {x.rsi ?? "–"} · {x.vs20 == null ? "" : `${x.vs20 >= 0 ? "+" : "−"}${Math.abs(x.vs20)}% vs 20-day`}</div>
              )}
            </div>
          </div>
          <ul className="mt-1.5 space-y-0.5 text-sm text-ink">
            {x.reasons.slice(0, 3).map((r) => (
              <li key={r} className="flex gap-2"><span className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${up ? "bg-gain" : "bg-loss"}`} />{r}</li>
            ))}
          </ul>
          {(x.support != null || x.resistance != null) && (
            <div className="mt-1.5 text-xs text-muted num">
              {x.support != null && <>Support ₹{inr(x.support)}</>}{x.support != null && x.resistance != null && " · "}{x.resistance != null && <>Resistance ₹{inr(x.resistance)}</>}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export default function Prediction() {
  const { data } = useData();
  const [o, setO] = useState<Outlook | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const res = await fetch("/api/outlook", { cache: "no-store" });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.detail ? `${j.error} (${j.detail})` : j?.error || `Server answered ${res.status}`);
      setO(j);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      busy.current = false;
    }
  }, []);

  // Rebuild whenever the dashboard's data refreshes, and every 8 s while history is still loading.
  useEffect(() => { load(); }, [load, data?.generated]);
  const loadingHist = o?.history.indices === "loading" || o?.history.stocks === "loading";
  useEffect(() => {
    if (!loadingHist) return;
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [loadingHist, load]);

  if (!o) return err ? <Card title="Couldn't build the outlook">{err}</Card> : <Loading />;

  const cur = o.indices.find((i) => i.name === sel) ?? o.indices[0];
  const nifty = o.indices[0];
  const v = o.market.vix;

  return (
    <div className="space-y-7">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Prediction: market outlook</h1>
        <p className="mt-1 max-w-3xl text-muted">
          Where the market is leaning for the <b className="text-ink">{o.horizon}</b>, after all the analysis: trend, momentum (RSI, MACD, moving averages),
          volatility, breadth, institutional flows and today&apos;s signals. Updated {timeIST(o.generated)}.
        </p>
      </div>

      <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
        <AlertTriangle size={18} className="mt-0.5 shrink-0" />
        <p>
          <b>Rule-based outlook, not a forecast and not investment advice.</b> These calls come from fixed indicator rules applied to past prices.
          Markets often do the opposite, especially around news, results, policy decisions and global events. A &ldquo;high confidence&rdquo; outlook only means
          the indicators agree with each other, not that the move will happen. Always use a stop-loss and never trade money you can&apos;t afford to lose.
        </p>
      </div>

      {(loadingHist || o.notes.length > 0) && (
        <p className="flex items-start gap-2 rounded-xl border border-line bg-surface p-3 text-sm text-ink">
          {loadingHist && <Loader2 size={16} className="mt-0.5 shrink-0 animate-spin text-gain motion-reduce:animate-none" />}
          <span>{o.notes.join(" ")}</span>
        </p>
      )}

      {/* Headline: the overall market call (Nifty 50) */}
      <section className={`card relative overflow-hidden`}>
        <div className={`absolute inset-y-0 left-0 w-1.5 ${biasTone[nifty.bias].bar}`} />
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-medium text-muted">Overall market (Nifty 50), {o.horizon}</span>
          <BiasBadge b={nifty.bias} conf={nifty.confidence} big />
          <span className="text-sm text-muted">{nifty.confidence} confidence</span>
        </div>
        <p className="mt-3 text-lg font-medium text-strong">{nifty.summary}</p>
        <p className="mt-2 text-xs text-muted">Sensex is a BSE index and isn&apos;t in NSE&apos;s data; it usually moves closely with the Nifty 50.</p>
      </section>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard title="India VIX (fear gauge)" value={v ? v.last.toFixed(2) : "–"}
          sub={v ? <><span className={v.pct >= 0 ? "text-loss" : "text-gain"}>{pct(v.pct)}</span> · {v.level === "calm" ? "calm: small swings expected" : v.level === "normal" ? "normal swings expected" : v.level === "elevated" ? "elevated: bigger swings likely" : "high: sharp swings likely, confidence lowered"}</> : "not available"} />
        <StatCard title="Foreign investors (FII)" value={o.market.fiiNet == null ? "–" : <span className={o.market.fiiNet >= 0 ? "text-gain" : "text-loss"}>{o.market.fiiNet >= 0 ? "+" : "−"}₹{inr(Math.abs(o.market.fiiNet), 0)} cr</span>}
          sub={o.market.diiNet == null ? "net cash-market flow" : `Domestic (DII) ${o.market.diiNet >= 0 ? "+" : "−"}₹${inr(Math.abs(o.market.diiNet), 0)} cr`} />
        <StatCard title="Stocks in up-trends" value={o.market.above20 ? `${Math.round(o.market.above20.share * 100)}%` : "–"}
          sub={o.market.above20 ? `of ${o.market.above20.of} stocks are above their 20-day average` : "needs price history"} />
        <StatCard title="Price history used" value={o.history.indices === "sample" ? "Sample" : `${o.history.loaded} days`}
          sub={o.history.indices === "sample" ? "made-up history for sample mode" : o.history.indices === "ok" ? "daily closes from NSE's archive" : o.history.indices === "loading" ? "still loading…" : "incomplete: confidence lowered"} />
      </div>

      <section>
        <h2 className="mb-1 text-lg font-semibold">Index outlook</h2>
        <p className="mb-3 text-sm text-muted">Tap an index to see the reasoning, levels and chart. Dots = confidence (1 to 3).</p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {o.indices.map((i) => <IndexCard key={i.name} o={i} on={i.name === cur.name} select={() => setSel(i.name)} />)}
        </div>
      </section>

      <section className="space-y-4" aria-label={`${cur.short} details`}>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xl font-semibold">{cur.short}</h2>
          <BiasBadge b={cur.bias} conf={cur.confidence} />
          <span className="text-sm text-muted">score {cur.score > 0 ? "+" : cur.score < 0 ? "−" : ""}{Math.abs(cur.score)} · {Math.round(cur.agreement * 100)}% of the evidence agrees</span>
          <Link href={chartHref("index", cur.name)} className="tap ml-auto text-sm font-semibold text-gain hover:underline">Intraday chart →</Link>
        </div>
        <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          <Card title="Last 60 sessions" hint="Daily closes with the 20- and 50-day averages. Price above rising averages = up-trend.">
            <OutlookChart o={cur} />
          </Card>
          <Card title="Key levels" hint="Nearest support (below) and resistance (above), from pivots, averages, recent highs and lows, and option walls.">
            <LevelLadder o={cur} />
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          <Card title="Why: the evidence" hint="Each clue adds points for up (+) or down (−). Total +2 or more = Bullish, −2 or less = Bearish, otherwise Neutral.">
            <ul className="divide-y divide-line">
              {cur.factors.map((f) => (
                <li key={f.name} className={`flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 ${f.available ? "" : "opacity-55"}`}>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-strong">{f.name}</div>
                    <div className="text-sm text-ink">{f.reading}</div>
                  </div>
                  <Effect pts={f.pts} />
                </li>
              ))}
              <li className="flex items-center justify-between gap-4 pt-3">
                <b className="text-sm text-strong">Total</b>
                <Effect pts={cur.score} max={6} />
              </li>
            </ul>
          </Card>
          <div className="space-y-4">
            <Card title="What would change the view">
              <ul className="space-y-2 text-sm text-ink">
                {cur.scenarios.map((s) => <li key={s} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />{s}</li>)}
              </ul>
            </Card>
            <Card title="Indicator readings">
              <dl className="grid grid-cols-2 gap-2 text-sm">
                {[
                  ["RSI (14)", cur.ind.rsi ?? "–"],
                  ["MACD histogram", cur.ind.macdHist == null ? "–" : cur.ind.macdHist.toFixed(1)],
                  ["20-day average", lvl(cur.ind.sma20)],
                  ["50-day average", lvl(cur.ind.sma50)],
                  ["5-session change", pct(cur.ind.chg5, 1)],
                  ["20-session change", pct(cur.ind.chg20, 1)],
                  ["Avg daily range (ATR)", lvl(cur.ind.atr)],
                  ["Sessions used", cur.ind.sessions],
                ].map(([k, val]) => (
                  <div key={String(k)} className="rounded-lg bg-surface px-2.5 py-1.5">
                    <dt className="text-[11px] text-muted">{k}</dt>
                    <dd className="num font-semibold text-strong">{val}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          </div>
        </div>
      </section>

      <section>
        <h2 className="mb-1 text-lg font-semibold">Stocks with the strongest and weakest setups</h2>
        <p className="mb-3 text-sm text-muted">
          {o.stocksBasis === "history"
            ? "Ranked by trend (20-day average), momentum (RSI), 20-day breakouts, the last 5 sessions and today's volume signal."
            : "Ranked on today's volume signals only, until price history has loaded."}
        </p>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title={<span className="flex items-center gap-2"><TrendingUp className="text-gain" size={20} />Strongest setups</span>} hint="Up-trend with momentum. Watch for a dip towards support rather than chasing.">
            <SetupList rows={o.strongest} side="strong" basis={o.stocksBasis} />
          </Card>
          <Card title={<span className="flex items-center gap-2"><TrendingDown className="text-loss" size={20} />Weakest setups</span>} hint="Down-trend with weak momentum. Avoid fresh buying until they recover.">
            <SetupList rows={o.weakest} side="weak" basis={o.stocksBasis} />
          </Card>
        </div>
      </section>

      <Card title="How this outlook is made">
        <div className="grid gap-4 text-sm text-ink md:grid-cols-2">
          <ul className="list-disc space-y-1 pl-5">
            <li><b>Trend</b> (±2): price above or below its 20-day average, and the 20-day above or below the 50-day.</li>
            <li><b>Momentum</b> (±1): RSI 60+ counts up, 40 or below counts down. Above 75 or below 25 counts little, because stretched markets often pause.</li>
            <li><b>MACD</b> (±1): above its signal line and widening counts up; below and widening counts down.</li>
            <li><b>Today&apos;s signals</b> (±1.5): the BUY / SELL / WAIT call from the Today&apos;s calls page.</li>
            <li><b>Breadth</b> (±1): share of the index&apos;s stocks above their own 20-day average.</li>
            <li><b>FII flows</b> (±½): foreign investors&apos; net buying or selling of ₹1,000 cr or more.</li>
          </ul>
          <ul className="list-disc space-y-1 pl-5">
            <li><b>Bias:</b> total +2 or more = Bullish, −2 or less = Bearish, otherwise Neutral (range-bound).</li>
            <li><b>Confidence</b> depends on how big the total is and how much of the evidence agrees. It drops a step when India VIX is high or jumps, and stays Low when price history is short.</li>
            <li><b>Levels:</b> pivot points from the last session, 20- and 50-day averages, 20-day high and low, today&apos;s range and the biggest option call / put walls.</li>
            <li><b>Range:</b> one standard deviation of the last 20 daily moves, stretched to 5 sessions.</li>
            <li>Daily history comes from NSE&apos;s end-of-day archive files (60 sessions for indices, 30 for stocks), adjusted for splits and bonuses.</li>
          </ul>
        </div>
      </Card>

      <p className="rounded-xl bg-surface p-3 text-xs leading-relaxed text-muted">
        <b className="text-ink">Educational only. Not investment advice, and not a SEBI-registered adviser.</b> The outlook applies the same fixed rules every day and has not been
        tested for accuracy on past data. Past patterns don&apos;t guarantee future moves. Check anything that matters with your broker or a registered adviser.
      </p>
    </div>
  );
}
