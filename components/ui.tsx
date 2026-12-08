"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, ChevronDown, Info } from "lucide-react";
import type { Confidence, StockSignal } from "@/lib/types";
import { chartHref, inr, pct } from "@/lib/format";

export function Delta({ v, suffix = "%", className = "" }: { v: number | null | undefined; suffix?: string; className?: string }) {
  if (v == null || !Number.isFinite(v)) return <span className="pill bg-surface text-muted">–</span>;
  const up = v >= 0;
  return (
    <span className={`pill ${up ? "bg-gain-soft text-gain" : "bg-loss-soft text-loss"} ${className}`}>
      {up ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
      <span className="num">{Math.abs(v).toFixed(2)}{suffix}</span>
    </span>
  );
}

export function Card({ title, hint, action, children, className = "" }: { title?: React.ReactNode; hint?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            {title && <h2 className="text-base font-semibold leading-tight sm:text-lg">{title}</h2>}
            {hint && <p className="mt-0.5 text-sm text-muted">{hint}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function StatCard({ icon, title, value, delta, sub, tone }: { icon?: React.ReactNode; title: string; value: React.ReactNode; delta?: React.ReactNode; sub?: React.ReactNode; tone?: "brand" }) {
  if (tone === "brand")
    return (
      <div className="hero card-hover">
        <div className="flex items-center justify-between text-sm text-muted"><span>{title}</span>{icon && <span className="grid h-8 w-8 place-items-center rounded-full bg-gain text-white">{icon}</span>}</div>
        <div className="mt-3 text-2xl font-semibold text-strong num sm:text-3xl">{value}</div>
        <div className="mt-2 text-xs text-ink">{sub}</div>
      </div>
    );
  return (
    <div className="card card-hover">
      <div className="flex items-center justify-between label"><span>{title}</span>{icon && <span className="grid h-8 w-8 place-items-center rounded-full bg-surface text-muted">{icon}</span>}</div>
      <div className="mt-3 text-2xl font-semibold text-strong num sm:text-3xl">{value}</div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">{delta}{sub}</div>
    </div>
  );
}

const confDots: Record<Confidence, number> = { High: 3, Medium: 2, Low: 1 };

export function SignalBadge({ x, size = "sm" }: { x: StockSignal; size?: "sm" | "lg" }) {
  const s = x.sig.side;
  const tone =
    s === "buy" ? "bg-gain text-white" : s === "sell" ? "bg-loss text-white" : "bg-surface text-muted ring-1 ring-line";
  const text = s === "buy" ? "Buying" : s === "sell" ? "Selling" : "Weak";
  return (
    <span className={`pill ${tone} ${size === "lg" ? "px-3 py-1 text-sm" : ""}`} title={`${x.sig.confidence} confidence`}>
      {text}
      <span className="ml-0.5 inline-flex gap-0.5" aria-label={`${x.sig.confidence} confidence`}>
        {[1, 2, 3].map((i) => (
          <span key={i} className={`h-1.5 w-1.5 rounded-full ${i <= confDots[x.sig.confidence] && s !== "neutral" ? "bg-white" : "bg-current opacity-30"}`} />
        ))}
      </span>
    </span>
  );
}

export function VolumeTag({ x }: { x: StockSignal }) {
  const r = x.sig.relVol;
  if (r == null) return <span className="text-faint">–</span>;
  const strong = r >= 2, mid = r >= 1.3;
  return (
    <span className={`num font-semibold ${strong ? "text-accent" : mid ? "text-strong" : "text-faint"}`} title={x.sig.volBasis === "average" ? "Volume vs this stock's usual volume for this time of day" : "Turnover vs the typical stock today"}>
      {r.toFixed(1)}×
    </span>
  );
}

export function RangeBar({ x }: { x: StockSignal }) {
  const p = Math.round(x.sig.rangePos * 100);
  return (
    <span className="relative inline-block h-2 w-16 rounded-full bg-line align-middle" title={`Day low ₹${inr(x.low)} · high ₹${inr(x.high)}`}>
      <span className={`absolute -top-1 h-4 w-1 rounded ${p >= 50 ? "bg-gain" : "bg-loss"}`} style={{ left: `calc(${p}% - 2px)` }} />
    </span>
  );
}

export function TopPick({ x, rank }: { x: StockSignal; rank: number }) {
  const buy = x.pct >= 0;
  return (
    <div className={`card card-hover relative overflow-hidden`}>
      <div className={`absolute inset-y-0 left-0 w-1 ${buy ? "bg-gain" : "bg-loss"}`} />
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs text-muted">{x.sig.side === "neutral" ? `#${rank} most ${buy ? "rising" : "falling"} (no confirmed signal)` : `#${rank} strongest ${buy ? "buying" : "selling"}`}</div>
          <Link href={chartHref("stock", x.s)} className="tap -my-2 py-2 text-lg font-semibold text-strong hover:text-gain">{x.s}</Link>
          <div className="text-sm text-muted num">₹{inr(x.last)}</div>
        </div>
        <div className="text-right">
          <div className={`text-2xl font-semibold num ${buy ? "text-gain" : "text-loss"}`}>{pct(x.pct)}</div>
          <SignalBadge x={x} />
        </div>
      </div>
      <ul className="mt-3 space-y-1 text-sm text-ink">
        {x.sig.reasons.slice(0, 3).map((r) => (
          <li key={r} className="flex gap-2"><span className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${buy ? "bg-gain" : "bg-loss"}`} />{r}</li>
        ))}
      </ul>
    </div>
  );
}

export function SignalTable({ rows, empty = "No stocks to show." }: { rows: StockSignal[]; empty?: string }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted">{empty}</p>;
  return (
    <>
    <ul className="divide-y divide-line sm:hidden">
      {rows.map((x) => {
        const isOpen = open === x.s;
        return (
          <li key={x.s}>
            <button className="flex min-h-14 w-full items-center justify-between gap-3 py-2.5 text-left" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : x.s)}>
              <span className="min-w-0">
                <span className="flex items-center gap-1 font-semibold text-strong"><ChevronDown size={14} className={`transition ${isOpen ? "rotate-180" : ""}`} />{x.s}</span>
                <span className="block text-sm text-muted num">₹{inr(x.last)} <span className={x.pct >= 0 ? "text-gain" : "text-loss"}>{pct(x.pct)}</span></span>
              </span>
              <span className="flex shrink-0 items-center gap-3">
                <span className="text-right text-xs text-muted">Volume<span className="block text-sm"><VolumeTag x={x} /></span></span>
                <SignalBadge x={x} />
              </span>
            </button>
            {isOpen && (
              <div className="mb-3 rounded-xl bg-surface px-3 py-3">
                <div className="mb-1 text-xs font-semibold text-muted">Why: {x.sig.label}{x.sig.side !== "neutral" ? `, ${x.sig.confidence.toLowerCase()} confidence` : ""}{x.sig.oiLabel ? ` · ${x.sig.oiLabel}` : ""}</div>
                <ul className="list-disc space-y-0.5 pl-5 text-sm text-ink">{x.sig.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                <Link href={chartHref("stock", x.s)} className="tap mt-1 text-sm font-semibold text-gain hover:underline">View {x.s} chart →</Link>
              </div>
            )}
          </li>
        );
      })}
    </ul>
    <div className="-mx-2 hidden overflow-x-auto sm:block">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left">
            <th className="th">Stock</th>
            <th className="th text-right">Price ₹</th>
            <th className="th hidden text-right sm:table-cell">Today</th>
            <th className="th text-right" title="Volume compared with usual">Volume</th>
            <th className="th hidden sm:table-cell">Day range</th>
            <th className="th">Signal</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => (
            <FragmentRow key={x.s} x={x} open={open === x.s} toggle={() => setOpen(open === x.s ? null : x.s)} />
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

function FragmentRow({ x, open, toggle }: { x: StockSignal; open: boolean; toggle: () => void }) {
  return (
    <>
      <tr className="cursor-pointer border-t border-line transition-colors hover:bg-surface" onClick={toggle}>
        <td className="px-2 py-3">
          <button className="tap -my-2 gap-1 py-2 font-semibold text-strong" aria-expanded={open} onClick={(e) => { e.stopPropagation(); toggle(); }}>
            <ChevronDown size={14} className={`transition ${open ? "rotate-180" : ""}`} />{x.s}
          </button>
        </td>
        <td className="px-2 py-3 text-right num">{inr(x.last)}<div className={`text-xs font-medium sm:hidden ${x.pct >= 0 ? "text-gain" : "text-loss"}`}>{pct(x.pct)}</div></td>
        <td className={`hidden px-2 py-3 text-right num font-medium sm:table-cell ${x.pct >= 0 ? "text-gain" : "text-loss"}`}>{pct(x.pct)}</td>
        <td className="px-2 py-3 text-right"><VolumeTag x={x} /></td>
        <td className="hidden px-2 py-3 sm:table-cell"><RangeBar x={x} /></td>
        <td className="px-2 py-3"><SignalBadge x={x} /></td>
      </tr>
      {open && (
        <tr className="bg-surface">
          <td colSpan={6} className="px-4 py-3">
            <div className="mb-1 text-xs font-semibold text-muted">Why: {x.sig.label}{x.sig.side !== "neutral" ? `, ${x.sig.confidence.toLowerCase()} confidence` : ""}{x.sig.oiLabel ? ` · ${x.sig.oiLabel}` : ""}</div>
            <ul className="list-disc space-y-0.5 pl-5 text-sm text-ink">
              {x.sig.reasons.map((r) => <li key={r}>{r}</li>)}
            </ul>
            <Link href={chartHref("stock", x.s)} className="tap mt-1 text-sm font-semibold text-gain hover:underline">View {x.s} chart →</Link>
          </td>
        </tr>
      )}
    </>
  );
}

export function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex gap-2 rounded-xl border border-line bg-surface p-3 text-sm text-ink">
      <Info size={16} className="mt-0.5 shrink-0 text-accent" />
      <span>{children}</span>
    </p>
  );
}

export function Loading() {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {[0, 1, 2].map((i) => <div key={i} className="card h-40 animate-pulse motion-reduce:animate-none" />)}
    </div>
  );
}
