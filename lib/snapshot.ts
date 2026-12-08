import "server-only";
import { config } from "./config";
import { buildLive } from "./live";
import { buildSample } from "./sample";
import type { Snapshot } from "./types";

/**
 * One shared snapshot per server process, refreshed at most every NSE_CACHE_SECONDS.
 * Requests during a refresh get the previous snapshot right away (stale-while-revalidate),
 * so a page load never waits on NSE unless there is nothing cached yet.
 */
type State = { snap: Snapshot | null; at: number; lastLive: Snapshot | null; refreshing: Promise<Snapshot> | null; lastError: string; failedAt?: number };
const g = globalThis as unknown as { __snap?: State };
const st: State = (g.__snap ??= { snap: null, at: 0, lastLive: null, refreshing: null, lastError: "" });

async function refresh(): Promise<Snapshot> {
  if (config.dataMode === "sample") return buildSample("DATA_MODE is set to sample.");
  try {
    const live = await buildLive();
    st.lastLive = live;
    st.lastError = "";
    return live;
  } catch (e) {
    st.lastError = (e as Error).message || "NSE request failed";
    if (st.lastLive) {
      return { ...st.lastLive, mode: "stale", notes: [`Latest refresh failed (${st.lastError}). Showing the last good NSE data.`] };
    }
    if (config.dataMode === "live") throw e;
    return buildSample(`NSE could not be reached from this server (${st.lastError}). Showing sample data.`);
  }
}

export async function getSnapshot(): Promise<Snapshot> {
  const fresh = Date.now() - st.at < config.cacheSeconds * 1000;
  if (st.snap && fresh) return st.snap;
  // DATA_MODE=live with nothing cached: don't hit NSE again on every request after a failure.
  if (!st.snap && !st.refreshing && st.failedAt && Date.now() - st.failedAt < config.cacheSeconds * 1000) {
    throw new Error(st.lastError || "NSE request failed");
  }
  if (!st.refreshing) {
    st.refreshing = refresh()
      .then((s) => {
        st.snap = s;
        st.at = Date.now();
        st.failedAt = undefined;
        return s;
      })
      .catch((e) => {
        st.failedAt = Date.now();
        throw e;
      })
      .finally(() => {
        st.refreshing = null;
      });
  }
  // Serve the previous snapshot while a refresh runs; wait only on the first one.
  return st.snap ?? st.refreshing;
}

export function health() {
  return {
    dataMode: config.dataMode,
    cachedAt: st.at ? new Date(st.at).toISOString() : null,
    mode: st.snap?.mode ?? null,
    refreshing: !!st.refreshing,
    lastError: st.lastError || null,
    status: st.snap?.status ?? {},
  };
}

/** The cached snapshot, without triggering a refresh (used to anchor charts to today's prices). */
export function peekSnapshot(): Snapshot | null {
  return st.snap;
}
