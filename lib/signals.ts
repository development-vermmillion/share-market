import type { Confidence, Signal, Stock, StockSignal } from "./types";

/**
 * Volume-based buying / selling inference.
 *
 * NSE does not publish who is buying or selling. These rules read the footprints
 * that large buying or selling usually leaves in public data:
 *  - volume well above the stock's usual level for this time of day,
 *  - the direction of the price move and where the price sits in today's range,
 *  - delivery % above its usual level (shares taken home, not just day-traded),
 *  - pending buy vs sell orders in the order book,
 *  - futures open interest (long build-up, short build-up, short covering, long unwinding).
 * Each piece of evidence adds or removes points. The total gives the side and the confidence.
 * It is an inference, not a confirmation, and not a forecast.
 */

/** Share of a full day's volume usually traded after a fraction f of the session (front-loaded). */
export function volumeCurve(f: number): number {
  if (f >= 1) return 1;
  return Math.max(0.05, Math.pow(Math.max(0, f), 0.8));
}

const fmt = (n: number, d = 1) => n.toFixed(d);

export function classify(x: Stock, ctx: { elapsedFrac: number; medianVal: number; useOrderBook?: boolean }): Signal {
  const rangePos = x.high > x.low ? (x.last - x.low) / (x.high - x.low) : 0.5;
  let relVol: number | null = null;
  let volBasis: Signal["volBasis"] = "peers";
  if (x.avgVol && x.avgVol > 0 && x.vol > 0) {
    relVol = x.vol / (x.avgVol * volumeCurve(ctx.elapsedFrac));
    volBasis = "average";
  } else if (x.val > 0 && ctx.medianVal > 0) {
    relVol = x.val / ctx.medianVal;
  }

  const dir = Math.abs(x.pct) < 0.15 ? 0 : Math.sign(x.pct);
  const reasons: string[] = [];
  let pts = 0;

  // 1. Volume
  if (relVol != null) {
    const where = volBasis === "average" ? "its usual level for this time of day" : "the typical stock today";
    if (volBasis === "peers") {
      // Without the stock's own history, comparing with other stocks mostly measures company size
      // (large caps always trade more), so it is shown for context but earns no points.
      reasons.push(`Turnover is ${fmt(relVol)}× the typical stock today (this stock's usual volume is unavailable, so volume is not counted).`);
    } else if (relVol >= 2 && dir !== 0) {
      pts += 2 * dir;
      reasons.push(`Volume is ${fmt(relVol)}× ${where}: heavy ${dir > 0 ? "buying" : "selling"} interest.`);
    } else if (relVol >= 1.3 && dir !== 0) {
      pts += dir;
      reasons.push(`Volume is ${fmt(relVol)}× ${where}.`);
    } else if (relVol < 0.7) {
      reasons.push(`Volume is light (${fmt(relVol)}× ${where}), so the move is less convincing.`);
    }
  }

  // 2. Price move
  if (Math.abs(x.pct) >= 1) {
    pts += dir;
    reasons.push(`Price is ${x.pct > 0 ? "up" : "down"} ${fmt(Math.abs(x.pct), 2)}% today.`);
  }

  // 3. Where the price sits in today's range
  if (rangePos >= 0.75 && dir > 0 && x.high > x.low) {
    pts += 1;
    reasons.push("Trading near the day's high: buyers are in control.");
  } else if (rangePos <= 0.25 && dir < 0 && x.high > x.low) {
    pts -= 1;
    reasons.push("Trading near the day's low: sellers are in control.");
  }

  // 4. Delivery
  const del = x.delToday ?? x.delPrev ?? null;
  if (del != null && x.avgDel && dir !== 0 && del >= Math.max(35, x.avgDel * 1.2)) {
    pts += dir;
    reasons.push(
      x.delToday != null
        ? `${fmt(del, 0)}% of traded shares are taken for delivery vs ${fmt(x.avgDel, 0)}% usually: longer-term investors, not just day traders.`
        : `In the last session ${fmt(del, 0)}% of traded shares were taken for delivery vs ${fmt(x.avgDel, 0)}% usually (today's figure is published after the close).`,
    );
  }

  // 5. Order book
  if (ctx.useOrderBook !== false && x.bq != null && x.sq != null && x.bq + x.sq > 0) {
    const imb = (x.bq - x.sq) / (x.bq + x.sq);
    if (imb > 0.25) {
      pts += 1;
      reasons.push(`Waiting buy orders outnumber sell orders ${fmt(x.bq / Math.max(1, x.sq))} to 1.`);
    } else if (imb < -0.25) {
      pts -= 1;
      reasons.push(`Waiting sell orders outnumber buy orders ${fmt(x.sq / Math.max(1, x.bq))} to 1.`);
    }
  }

  // 6. Futures open interest
  let oiLabel: string | undefined;
  if (x.oiChgPct != null && Math.abs(x.oiChgPct) >= 2 && dir !== 0) {
    const oi = `${x.oiChgPct > 0 ? "+" : ""}${fmt(x.oiChgPct)}%`;
    if (dir > 0 && x.oiChgPct > 0) {
      pts += 1;
      oiLabel = "Long build-up";
      reasons.push(`Futures: new buy positions are being added (open interest ${oi}).`);
    } else if (dir < 0 && x.oiChgPct > 0) {
      pts -= 1;
      oiLabel = "Short build-up";
      reasons.push(`Futures: new sell positions are being added (open interest ${oi}).`);
    } else if (dir > 0) {
      pts += 0.5;
      oiLabel = "Short covering";
      reasons.push(`Futures: sellers are closing positions (open interest ${oi}); this kind of rise can fade.`);
    } else {
      pts -= 0.5;
      oiLabel = "Long unwinding";
      reasons.push(`Futures: buyers are closing positions (open interest ${oi}).`);
    }
  }

  const side = pts >= 2 ? "buy" : pts <= -2 ? "sell" : "neutral";
  let confidence: Confidence = Math.abs(pts) >= 5 ? "High" : Math.abs(pts) >= 3 ? "Medium" : "Low";
  if ((relVol == null || volBasis === "peers" || relVol < 1) && confidence !== "Low") confidence = "Low";
  const label = side === "buy" ? "Buying" : side === "sell" ? "Selling" : "No clear signal";
  const score = pts + x.pct * 0.15 + (relVol && volBasis === "average" ? Math.log2(Math.max(0.25, relVol)) * 0.5 * dir : 0);
  if (!reasons.length) reasons.push("Nothing unusual in price or volume.");
  return { side, label, confidence, score, relVol, volBasis, rangePos, reasons, oiLabel };
}

export function median(values: number[]) {
  const v = values.filter((n) => n > 0).sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : 1;
}

/** useOrderBook: pending orders only mean something while the market is open. */
export function classifyAll(list: Stock[], elapsedFrac: number, useOrderBook = true): StockSignal[] {
  const medianVal = median(list.map((x) => x.val));
  return list.map((x) => ({ ...x, sig: classify(x, { elapsedFrac, medianVal, useOrderBook }) }));
}

export function rank(universe: StockSignal[]) {
  const buying = universe
    .filter((x) => x.pct > 0)
    .sort((a, b) => b.sig.score - a.sig.score)
    .slice(0, 10);
  const selling = universe
    .filter((x) => x.pct < 0)
    .sort((a, b) => a.sig.score - b.sig.score)
    .slice(0, 10);
  const pick3 = (l: StockSignal[], side: "buy" | "sell") => {
    const strong = l.filter((x) => x.sig.side === side);
    return (strong.length >= 3 ? strong : [...strong, ...l.filter((x) => x.sig.side !== side)]).slice(0, 3);
  };
  return { buying, selling, top3Buy: pick3(buying, "buy"), top3Sell: pick3(selling, "sell") };
}
