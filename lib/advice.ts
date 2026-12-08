import type { Confidence, IndexRow, OptionInfo, StockSignal } from "./types";

/**
 * Turns the existing readings into one plain call per index or stock: BUY, SELL or WAIT,
 * with a one-line reason and simple levels (entry, stop-loss, target).
 *
 * These are inferences from today's price, volume and options data. They describe what the
 * data leans towards right now; they are not forecasts and not advice.
 */
export type Action = "BUY" | "SELL" | "WAIT";

export interface Call {
  action: Action;
  confidence: Confidence;
  why: string;
  points: string[];
  entry: number | null;
  stop: number | null;
  target: number | null;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Levels for a trade in the direction of the call.
 * Stop-loss sits just beyond today's low (buy) or high (sell), kept between minRisk and maxRisk of the price.
 * Target is twice the risk (1 : 2 risk to reward).
 */
export function levels(action: Action, last: number, low: number | null | undefined, high: number | null | undefined, minRisk: number, maxRisk: number) {
  if (action === "WAIT" || !last) return { entry: null, stop: null, target: null };
  const buy = action === "BUY";
  const edge = buy ? (low ?? last * (1 - maxRisk)) * 0.998 : (high ?? last * (1 + maxRisk)) * 1.002;
  const risk = clamp(Math.abs(last - edge), last * minRisk, last * maxRisk);
  const r = (v: number) => (last >= 1000 ? Math.round(v) : Math.round(v * 20) / 20);
  return {
    entry: r(last),
    stop: r(buy ? last - risk : last + risk),
    target: r(buy ? last + 2 * risk : last - 2 * risk),
  };
}

/** Index call from today's move, where it sits in the day's range, breadth, stock signals inside it, and put-call ratio. */
export function indexCall(ix: IndexRow | undefined, members: StockSignal[] | undefined, oc: OptionInfo | undefined): Call {
  if (!ix) return { action: "WAIT", confidence: "Low", why: "No data for this index yet.", points: [], entry: null, stop: null, target: null };
  const pts: [number, string][] = [];
  const m = members ?? [];

  // 1. Momentum
  const a = Math.abs(ix.pct);
  if (a >= 0.3) pts.push([(a >= 0.8 ? 2 : 1) * Math.sign(ix.pct), `${ix.pct > 0 ? "Up" : "Down"} ${a.toFixed(2)}% today`]);

  // 2. Position in today's range
  if (ix.high != null && ix.low != null && ix.high > ix.low) {
    const rp = (ix.last - ix.low) / (ix.high - ix.low);
    if (rp >= 0.7) pts.push([1, "near the day's high"]);
    else if (rp <= 0.3) pts.push([-1, "near the day's low"]);
  }

  // 3. Breadth: share of member stocks rising (index rows carry adv/dec when members are not loaded)
  const up = m.length ? m.filter((x) => x.pct > 0).length : ix.adv ?? 0;
  const dn = m.length ? m.filter((x) => x.pct < 0).length : ix.dec ?? 0;
  if (up + dn >= 5) {
    const share = up / (up + dn);
    if (share >= 0.65) pts.push([1, `${up} of ${up + dn} stocks rising`]);
    else if (share <= 0.35) pts.push([-1, `${dn} of ${up + dn} stocks falling`]);
  }

  // 4. Volume-backed buying vs selling inside the index
  if (m.length) {
    const b = m.filter((x) => x.sig.side === "buy").length, s = m.filter((x) => x.sig.side === "sell").length;
    if (b - s >= 3) pts.push([1, `heavy-volume buying in ${b} stocks`]);
    else if (s - b >= 3) pts.push([-1, `heavy-volume selling in ${s} stocks`]);
  }

  // 5. Options: put-call ratio (half weight, it is a slow and debated clue)
  if (oc?.pcr != null) {
    if (oc.pcr >= 1.2) pts.push([0.5, `option writers see support (PCR ${oc.pcr})`]);
    else if (oc.pcr <= 0.75) pts.push([-0.5, `option writers see a ceiling (PCR ${oc.pcr})`]);
  }

  const total = pts.reduce((t, [p]) => t + p, 0);
  const action: Action = total >= 2.5 ? "BUY" : total <= -2.5 ? "SELL" : "WAIT";
  const confidence: Confidence = Math.abs(total) >= 4.5 ? "High" : Math.abs(total) >= 3.5 ? "Medium" : "Low";
  const agree = pts.filter(([p]) => (action === "SELL" ? p < 0 : p > 0)).map(([, t]) => t);
  const why =
    action === "WAIT"
      ? pts.length
        ? `Mixed picture: ${pts.map(([, t]) => t).slice(0, 2).join(", ")}. No clear direction.`
        : "Flat and quiet. No clear direction."
      : cap(agree.slice(0, 3).join(", ")) + ".";
  return { action, confidence, why, points: pts.map(([, t]) => t), ...levels(action, ix.last, ix.low, ix.high, 0.004, 0.015) };
}

/** Stock call: re-uses the existing volume-based signal. */
export function stockCall(x: StockSignal): Call {
  const action: Action = x.sig.side === "buy" ? "BUY" : x.sig.side === "sell" ? "SELL" : "WAIT";
  const first = x.sig.reasons[0] ?? "";
  const why =
    action === "WAIT"
      ? `No confirmed ${x.pct >= 0 ? "buying" : "selling"} yet. ${first}`
      : first;
  return { action, confidence: x.sig.confidence, why, points: x.sig.reasons, ...levels(action, x.last, x.low, x.high, 0.007, 0.03) };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const ACTION_TEXT: Record<Action, { label: string; hint: string }> = {
  BUY: { label: "BUY", hint: "Buyers in control" },
  SELL: { label: "SELL", hint: "Exit or avoid" },
  WAIT: { label: "WAIT", hint: "No clear signal" },
};
