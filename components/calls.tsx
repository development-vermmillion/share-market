"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { CandlestickChart, Star } from "lucide-react";
import type { Confidence } from "@/lib/types";
import { ACTION_TEXT, type Action, type Call } from "@/lib/advice";
import { inr, pct } from "@/lib/format";

const tone: Record<Action, { pill: string; bar: string; text: string }> = {
  BUY: { pill: "bg-gain text-white", bar: "bg-gain", text: "text-gain" },
  SELL: { pill: "bg-loss text-white", bar: "bg-loss", text: "text-loss" },
  WAIT: { pill: "bg-surface text-muted ring-1 ring-line", bar: "bg-faint", text: "text-muted" },
};
const dots: Record<Confidence, number> = { High: 3, Medium: 2, Low: 1 };

export function ActionBadge({ a, conf, big = false }: { a: Action; conf?: Confidence; big?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-lg font-bold tracking-wide ${tone[a].pill} ${big ? "px-3.5 py-1.5 text-lg" : "px-2 py-0.5 text-xs"}`}>
      {ACTION_TEXT[a].label}
      {conf && a !== "WAIT" && (
        <span className="inline-flex gap-0.5" aria-label={`${conf} confidence`} title={`${conf} confidence`}>
          {[1, 2, 3].map((i) => <span key={i} className={`h-1.5 w-1.5 rounded-full ${i <= dots[conf] ? "bg-white" : "ring-1 ring-inset ring-white/70"}`} />)}
        </span>
      )}
    </span>
  );
}

export function Levels({ c }: { c: Call }) {
  if (c.action === "WAIT" || c.entry == null) return null;
  const cell = (label: string, v: number | null, cls = "") => (
    <div className="rounded-lg bg-surface px-2 py-1.5 text-center">
      <div className="text-[11px] text-muted">{label}</div>
      <div className={`text-sm font-semibold num ${cls}`}>{inr(v, v != null && v >= 1000 ? 0 : 2)}</div>
    </div>
  );
  return (
    <div className="mt-3 grid grid-cols-3 gap-2">
      {cell("Entry near", c.entry, "text-strong")}
      {cell("Stop-loss", c.stop, "text-loss")}
      {cell("Target", c.target, "text-gain")}
    </div>
  );
}

export function CallCard({
  name, sub, last, change, c, star, onStar, changed, href,
}: {
  name: string; sub?: string; last: number | null | undefined; change: number | null | undefined; c: Call;
  star?: boolean; onStar?: () => void; changed?: string; href?: string;
}) {
  return (
    <div className="card card-hover relative overflow-hidden">
      <div className={`absolute inset-y-0 left-0 w-1.5 ${tone[c.action].bar}`} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            {href ? (
              <Link href={href} className="tap -my-2 truncate py-2 text-lg font-semibold text-strong hover:text-gain">{name}</Link>
            ) : (
              <h3 className="truncate text-lg font-semibold">{name}</h3>
            )}
            {onStar && (
              <button onClick={onStar} aria-label={star ? `Remove ${name} from watchlist` : `Add ${name} to watchlist`} className="tap -my-2 justify-center px-1.5 text-faint transition hover:text-amber-500">
                <Star size={16} className={star ? "fill-amber-400 text-amber-400" : ""} />
              </button>
            )}
          </div>
          <div className="text-sm text-muted num">
            {sub ? `${sub} · ` : ""}{inr(last)} <span className={(change ?? 0) >= 0 ? "text-gain" : "text-loss"}>{pct(change)}</span>
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <ActionBadge a={c.action} conf={c.confidence} big />
          <span className="text-[11px] text-muted">{c.action === "WAIT" ? ACTION_TEXT.WAIT.hint : `${c.confidence} confidence`}</span>
        </div>
      </div>
      {changed && <div className="mt-2 inline-block rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">Changed: {changed}</div>}
      <p className="mt-2 text-sm text-ink"><b className={tone[c.action].text}>Why: </b>{c.why}</p>
      <Levels c={c} />
      {href && (
        <Link href={href} className="tap -mb-1 mt-2 gap-1.5 text-sm font-semibold text-gain hover:underline">
          <CandlestickChart size={15} />View chart
        </Link>
      )}
    </div>
  );
}

/** A value kept in localStorage. */
export function useStored<T>(key: string, init: T) {
  const [v, setV] = useState<T>(init);
  useEffect(() => {
    try { const s = localStorage.getItem(key); if (s) setV(JSON.parse(s)); } catch { /* ignore */ }
  }, [key]);
  const set = (n: T) => {
    setV(n);
    try { localStorage.setItem(key, JSON.stringify(n)); } catch { /* private mode */ }
  };
  return [v, set] as const;
}
