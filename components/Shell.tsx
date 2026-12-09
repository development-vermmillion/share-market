"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Activity, BookOpen, Building2, CandlestickChart, ChartColumn, LayoutGrid, Moon, RefreshCw, Sun, Target, Telescope, TrendingUp } from "lucide-react";
import { useData } from "./DataProvider";
import { marketState, istParts } from "@/lib/market-time";
import { timeIST } from "@/lib/format";

const NAV = [
  { href: "/", label: "Today's calls", short: "Calls", icon: Target, mobile: true },
  { href: "/charts", label: "Charts", short: "Charts", icon: CandlestickChart, mobile: true },
  { href: "/market", label: "Market overview", short: "Market", icon: LayoutGrid, mobile: false },
  { href: "/indices", label: "Index details", short: "Indices", icon: ChartColumn, mobile: true },
  { href: "/signals", label: "Buying & selling", short: "Stocks", icon: TrendingUp, mobile: true },
  { href: "/big-players", label: "Big players", short: "Big players", icon: Building2, mobile: true },
  { href: "/prediction", label: "Prediction", short: "Predict", icon: Telescope, mobile: true },
  { href: "/learn", label: "How it works", short: "Help", icon: BookOpen, mobile: false },
];

function useClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function DataBadge() {
  const { data, error, loading, refresh, nextIn } = useData();
  const mode = data?.mode;
  const age = data ? (Date.now() - Date.parse(data.generated)) / 60000 : 0;
  const label = !data ? (error ? "No data" : "Loading") : mode === "sample" ? "Sample data" : mode === "stale" || age > 5 ? "Delayed" : "Live";
  const tone =
    label === "Live"
      ? "bg-gain-soft text-gain"
      : label === "Sample data"
        ? "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
        : "bg-loss-soft text-loss";
  return (
    <div className="flex items-center gap-2">
      <span className={`pill whitespace-nowrap ${tone}`} title={data?.source}>
        <span className={`h-1.5 w-1.5 rounded-full bg-current ${label === "Live" ? "animate-pulse motion-reduce:animate-none" : ""}`} />
        {label}
      </span>
      <span className="hidden text-xs text-muted xl:inline">
        {data ? `as of ${timeIST(data.generated)} · next in ${nextIn}s` : ""}
      </span>
      <button
        onClick={() => refresh(true)}
        className="grid h-11 w-11 place-items-center rounded-full text-muted transition hover:bg-surface hover:text-strong"
        aria-label="Refresh now"
      >
        <RefreshCw size={16} className={loading ? "animate-spin motion-reduce:animate-none" : ""} />
      </button>
    </div>
  );
}

function Logo() {
  return (
    <Link href="/" className="flex min-h-11 items-center gap-2" aria-label="Market Pulse home">
      <span className="grid h-8 w-8 place-items-center rounded-full bg-gain text-white"><Activity size={17} strokeWidth={2.5} /></span>
      <span className="whitespace-nowrap text-base font-semibold tracking-tight text-strong sm:text-lg">Market Pulse</span>
      <span className="hidden rounded-md bg-surface px-1.5 py-0.5 text-[11px] font-semibold text-muted sm:inline">NSE</span>
    </Link>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const now = useClock();
  const [dark, setDark] = useState(false);
  const { data } = useData();
  useEffect(() => {
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem("theme") : null;
    const d = saved ? saved === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    setDark(d);
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);
  const toggle = (d: boolean) => {
    setDark(d);
    try { localStorage.setItem("theme", d ? "dark" : "light"); } catch { /* private mode */ }
  };
  const ms = now ? marketState(now) : null;
  const t = now ? istParts(now) : null;

  return (
    <div className="min-h-screen pb-20 md:pb-0">
      <header className="sticky top-0 z-30 border-b border-line bg-panel/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1240px] items-center justify-between gap-4 px-4 sm:px-6">
          <Logo />
          <div className="flex items-center gap-3 sm:gap-4">
            <div className="hidden text-right text-sm leading-tight sm:block">
              <div className="num font-semibold text-strong">{t ? `${String(t.hour).padStart(2, "0")}:${String(t.minute).padStart(2, "0")}:${String(t.second).padStart(2, "0")} IST` : "--:--"}</div>
              <div className={`flex items-center justify-end gap-1 ${ms?.open ? "text-gain" : "text-muted"}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${ms?.open ? "bg-gain" : "bg-faint"}`} />Market {ms?.phase.toLowerCase() ?? ""}
              </div>
            </div>
            <DataBadge />
            <button onClick={() => toggle(!dark)} className="grid h-11 w-11 place-items-center rounded-full text-muted transition hover:bg-surface hover:text-strong" aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}>
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          </div>
        </div>
        <nav className="mx-auto hidden max-w-[1240px] gap-4 overflow-x-auto px-4 sm:px-6 md:flex lg:gap-7" aria-label="Sections">
          {NAV.map(({ href, label }) => {
            const on = path === href;
            return (
              <Link key={href} href={href} aria-current={on ? "page" : undefined}
                className={`relative shrink-0 whitespace-nowrap py-3 text-sm transition lg:text-[15px] ${on ? "font-semibold text-gain" : "font-medium text-muted hover:text-strong"}`}>
                {label}
                {on && <span className="absolute inset-x-0 -bottom-px h-[3px] rounded-t bg-gain" />}
              </Link>
            );
          })}
        </nav>
      </header>

      <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
        {data && data.mode !== "live" && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
            <b>{data.mode === "sample" ? "Sample data, not real prices." : "Delayed data."}</b>{" "}
            {data.notes[0] ?? data.source} {data.mode === "sample" && "Signals shown are examples of how the screens work, not real signals."}
          </div>
        )}

        <main className="mt-6">{children}</main>

        <footer className="mt-10 border-t border-line pb-8 pt-5 text-xs leading-relaxed text-muted">
          <p>
            <b className="text-ink">Educational only. Not investment advice.</b> This app reads public NSE data and does arithmetic; it never places orders.
            BUY, SELL and WAIT calls and the &ldquo;buying&rdquo; and &ldquo;selling&rdquo; signals are inferences from price, volume, delivery and open interest, not confirmed
            orders from any investor, and not forecasts. The Prediction tab is a rule-based outlook from indicators, not a guaranteed forecast. Data from NSE&apos;s website is unofficial for this use and can lag. Not a
            SEBI-registered adviser. Market hours 9:15 AM–3:30 PM IST, Mon–Fri; exchange holidays are not modelled.
          </p>
        </footer>
      </div>

      {/* Mobile bottom tab bar, app style */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] md:hidden" aria-label="Sections">
        {NAV.filter((n) => n.mobile).map(({ href, label, short, icon: I }) => {
          const on = path === href;
          return (
            <Link key={href} href={href} aria-label={label} aria-current={on ? "page" : undefined}
              className={`flex flex-col items-center gap-0.5 py-2 text-[11px] ${on ? "font-semibold text-gain" : "text-muted"}`}>
              <I size={20} strokeWidth={on ? 2.4 : 1.8} />
              {short}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
