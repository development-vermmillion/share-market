"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AreaSeries, CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, LineStyle, createChart,
  type IChartApi, type IPriceLine, type ISeriesApi, type MouseEventParams, type SeriesType, type UTCTimestamp,
} from "lightweight-charts";
import { CandlestickChart, LineChart, RefreshCw } from "lucide-react";
import { IST_OFFSET, TIMEFRAMES, type Candle, type ChartData, type ChartKind, type Timeframe } from "@/lib/candles";
import { marketState } from "@/lib/market-time";
import { inr } from "@/lib/format";
import { useStored } from "./calls";

const GAIN = "#00B386";
const LOSS = "#EB5B3C";
const REFRESH_MS = 30_000;

type Style = "line" | "candles";
export type ChartLevels = { entry?: number | null; stop?: number | null; target?: number | null };

const theme = (dark: boolean) => ({
  text: dark ? "#9a9ca8" : "#7c7e8c",
  grid: dark ? "#232428" : "#f0f0f2",
  border: dark ? "#2a2b30" : "#e9e9eb",
  bg: dark ? "#181818" : "#ffffff",
});

function useDark() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const el = document.documentElement;
    const read = () => setDark(el.classList.contains("dark"));
    read();
    const mo = new MutationObserver(read);
    mo.observe(el, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);
  return dark;
}

const ts = (t: number) => (t + IST_OFFSET) as UTCTimestamp; // the chart prints times as UTC, so shift to IST
const fmtVol = (v: number) => (v >= 1e7 ? `${(v / 1e7).toFixed(2)} Cr` : v >= 1e5 ? `${(v / 1e5).toFixed(2)} L` : v >= 1e3 ? `${(v / 1e3).toFixed(1)} K` : String(v));
const hhmm = (t: number) => new Date((t + IST_OFFSET) * 1000).toISOString().slice(11, 16);

export function PriceChart({ kind, symbol, title, levels }: { kind: ChartKind; symbol: string; title?: string; levels?: ChartLevels }) {
  const [style, setStyle] = useStored<Style>("mp.chartStyle", "candles");
  const [tf, setTf] = useStored<Timeframe>("mp.chartTf", 5);
  const [data, setData] = useState<ChartData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [hover, setHover] = useState<Candle | null>(null);
  const dark = useDark();

  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const price = useRef<ISeriesApi<SeriesType> | null>(null);
  const vol = useRef<ISeriesApi<"Histogram"> | null>(null);
  const lines = useRef<IPriceLine[]>([]);
  const byTime = useRef(new Map<number, Candle>());
  const fitKey = useRef("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/chart?kind=${kind}&symbol=${encodeURIComponent(symbol)}&tf=${tf}`, { cache: "no-store" });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error || `Server answered ${res.status}`);
      setData(j);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [kind, symbol, tf]);

  // Fetch on open and on every change of symbol or timeframe; refresh while the market is open.
  useEffect(() => {
    setData((d) => (d && d.symbol === symbol && d.kind === kind ? d : null));
    load();
    const t = setInterval(() => {
      if (document.visibilityState === "visible" && marketState().open) load();
    }, REFRESH_MS);
    return () => clearInterval(t);
  }, [load, symbol, kind]);

  // Create the chart once.
  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#7c7e8c", fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif", attributionLogo: true },
      grid: { vertLines: { visible: false }, horzLines: { color: "#f0f0f2" } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.24 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 4 },
      crosshair: { mode: CrosshairMode.Magnet },
      handleScale: { axisPressedMouseMove: { time: true, price: false } },
    });
    chart.current = c;
    const onMove = (p: MouseEventParams) => setHover(p.time ? byTime.current.get(Number(p.time) - IST_OFFSET) ?? null : null);
    c.subscribeCrosshairMove(onMove);
    return () => {
      c.unsubscribeCrosshairMove(onMove);
      c.remove();
      chart.current = null;
      price.current = null;
      vol.current = null;
    };
  }, []);

  // Colours follow the theme.
  useEffect(() => {
    const th = theme(dark);
    chart.current?.applyOptions({ layout: { textColor: th.text }, grid: { horzLines: { color: th.grid } }, crosshair: { vertLine: { labelBackgroundColor: dark ? "#2a2b30" : "#44475b" }, horzLine: { labelBackgroundColor: dark ? "#2a2b30" : "#44475b" } } });
  }, [dark]);

  // Draw the data.
  useEffect(() => {
    const c = chart.current;
    if (!c || !data) return;
    const cs = data.candles;
    byTime.current = new Map(cs.map((k) => [k.t, k]));
    const lastC = cs.at(-1)?.c ?? null;
    const base = data.prevClose ?? cs[0]?.o ?? null;
    const up = lastC != null && base != null ? lastC >= base : true;

    if (price.current) c.removeSeries(price.current);
    if (vol.current) c.removeSeries(vol.current);
    price.current = null;
    vol.current = null;
    lines.current = [];

    if (style === "candles") {
      const s = c.addSeries(CandlestickSeries, { upColor: GAIN, downColor: LOSS, borderUpColor: GAIN, borderDownColor: LOSS, wickUpColor: GAIN, wickDownColor: LOSS, priceLineVisible: true });
      s.setData(cs.map((k) => ({ time: ts(k.t), open: k.o, high: k.h, low: k.l, close: k.c })));
      price.current = s;
    } else {
      const col = up ? GAIN : LOSS;
      const s = c.addSeries(AreaSeries, { lineColor: col, lineWidth: 2, topColor: up ? "rgba(0,179,134,0.22)" : "rgba(235,91,60,0.22)", bottomColor: "rgba(0,0,0,0)", priceLineVisible: true, crosshairMarkerRadius: 4 });
      s.setData(cs.map((k) => ({ time: ts(k.t), value: k.c })));
      price.current = s;
    }

    c.priceScale("right").applyOptions({ scaleMargins: { top: 0.08, bottom: data.hasVolume ? 0.24 : 0.08 } });
    if (data.hasVolume) {
      const v = c.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
      c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.8, bottom: 0 }, visible: false });
      v.setData(cs.map((k) => ({ time: ts(k.t), value: k.v ?? 0, color: k.c >= k.o ? "rgba(0,179,134,0.45)" : "rgba(235,91,60,0.45)" })));
      vol.current = v;
    }

    const s = price.current!;
    // Keep yesterday's close and the call's levels inside the visible price range.
    const extra = [data.prevClose, levels?.entry, levels?.stop, levels?.target].filter((v): v is number => v != null && Number.isFinite(v));
    s.applyOptions({
      autoscaleInfoProvider: (orig: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
        const r = orig();
        if (!r?.priceRange || !extra.length) return r;
        return { ...r, priceRange: { minValue: Math.min(r.priceRange.minValue, ...extra), maxValue: Math.max(r.priceRange.maxValue, ...extra) } };
      },
    });
    const add = (p: number | null | undefined, color: string, t: string, style = LineStyle.Dashed) => {
      if (p == null || !Number.isFinite(p)) return;
      lines.current.push(s.createPriceLine({ price: p, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title: t }));
    };
    add(data.prevClose, "#a7a9b4", "Prev close", LineStyle.Dotted);
    add(levels?.entry, "#5367ff", "Entry");
    add(levels?.stop, LOSS, "Stop");
    add(levels?.target, GAIN, "Target");

    // Fit the whole session when the symbol, timeframe or style changes; keep the user's zoom on refreshes.
    const key = `${data.kind}:${data.symbol}:${data.tf}:${style}`;
    if (fitKey.current !== key) {
      c.timeScale().fitContent();
      fitKey.current = key;
    }
  }, [data, style, levels?.entry, levels?.stop, levels?.target]);

  const cs = data?.candles ?? [];
  const show = hover ?? cs.at(-1) ?? null;
  const base = data?.prevClose ?? cs[0]?.o ?? null;
  const chg = show && base ? show.c - base : null;
  const chgPct = chg != null && base ? (chg / base) * 100 : null;
  const dp = (n: number) => inr(n, n >= 1000 ? 1 : 2);

  return (
    <section className="card !p-0 overflow-hidden" aria-label={`${title ?? symbol} price chart`}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 sm:px-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-base font-semibold sm:text-lg">{title ?? symbol}</h2>
            {data && <ModeBadge mode={data.mode} />}
          </div>
          {show ? (
            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-sm num">
              <span className="text-xl font-semibold text-strong">{dp(show.c)}</span>
              {chg != null && <span className={chg >= 0 ? "text-gain" : "text-loss"}>{chg >= 0 ? "+" : "−"}{dp(Math.abs(chg))} ({chgPct!.toFixed(2)}%)</span>}
              <span className="text-xs text-muted">{hover ? `at ${hhmm(hover.t)}` : "latest"}</span>
            </div>
          ) : (
            <div className="mt-0.5 text-sm text-muted">{error ? "Chart unavailable" : "Loading chart…"}</div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="seg" role="group" aria-label="Candle size">
            {TIMEFRAMES.map((m) => (
              <button key={m} onClick={() => setTf(m)} aria-pressed={tf === m} className={`seg-btn ${tf === m ? "seg-on" : ""}`}>{m}m</button>
            ))}
          </div>
          <div className="seg" role="group" aria-label="Chart type">
            <button onClick={() => setStyle("line")} aria-pressed={style === "line"} className={`seg-btn ${style === "line" ? "seg-on" : ""}`} title="Line"><LineChart size={15} /><span className="sr-only sm:not-sr-only sm:ml-1">Line</span></button>
            <button onClick={() => setStyle("candles")} aria-pressed={style === "candles"} className={`seg-btn ${style === "candles" ? "seg-on" : ""}`} title="Candles"><CandlestickChart size={15} /><span className="sr-only sm:not-sr-only sm:ml-1">Candles</span></button>
          </div>
          <button onClick={load} className="grid h-10 w-10 place-items-center rounded-full text-muted hover:bg-surface hover:text-strong" aria-label="Reload chart">
            <RefreshCw size={15} className={loading ? "animate-spin motion-reduce:animate-none" : ""} />
          </button>
        </div>
      </div>

      {show && style === "candles" && (
        <div className="mt-1 flex flex-wrap gap-x-3 px-4 text-xs text-muted num sm:px-5">
          <span>O <b className="text-ink">{dp(show.o)}</b></span>
          <span>H <b className="text-ink">{dp(show.h)}</b></span>
          <span>L <b className="text-ink">{dp(show.l)}</b></span>
          <span>C <b className={show.c >= show.o ? "text-gain" : "text-loss"}>{dp(show.c)}</b></span>
          {show.v != null && data?.hasVolume && <span>Vol <b className="text-ink">{fmtVol(show.v)}</b></span>}
        </div>
      )}

      <div className="relative mt-2 h-[300px] sm:h-[380px]">
        <div ref={box} className="absolute inset-0" />
        {!cs.length && (
          <div className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-muted">
            {error ? <span>Couldn&apos;t load the chart: {error}</span> : data ? "NSE returned no trades for this session yet." : "Loading…"}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2.5 text-xs text-muted sm:px-5">
        <span>
          {data ? <>{data.source}{data.day ? ` · ${data.day}` : ""} · {tf}-minute candles · times in IST</> : " "}
        </span>
        {levels?.entry != null && <span className="flex items-center gap-3"><Key c="#5367ff" t="Entry" /><Key c={LOSS} t="Stop" /><Key c={GAIN} t="Target" /></span>}
      </div>
      {data?.note && (
        <p className={`px-4 pb-3 text-xs sm:px-5 ${data.mode === "sample" ? "font-medium text-amber-700 dark:text-amber-300" : "text-muted"}`}>{data.note}</p>
      )}
    </section>
  );
}

function Key({ c, t }: { c: string; t: string }) {
  return <span className="flex items-center gap-1"><span className="inline-block h-0 w-3.5 border-t-2 border-dashed" style={{ borderColor: c }} />{t}</span>;
}

function ModeBadge({ mode }: { mode: ChartData["mode"] }) {
  const m = {
    live: ["Live", "bg-gain-soft text-gain"],
    stale: ["Delayed", "bg-loss-soft text-loss"],
    sample: ["Sample", "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"],
  }[mode];
  return <span className={`pill ${m[1]}`}>{m[0]}</span>;
}
