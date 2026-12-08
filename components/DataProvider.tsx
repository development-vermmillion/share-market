"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { Snapshot } from "@/lib/types";

type Ctx = { data: Snapshot | null; error: string | null; loading: boolean; refresh: () => void; nextIn: number };
const DataCtx = createContext<Ctx>({ data: null, error: null, loading: true, refresh: () => {}, nextIn: 0 });

const EVERY = Math.max(15, Number(process.env.NEXT_PUBLIC_REFRESH_SECONDS) || 60);

export function DataProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [nextIn, setNextIn] = useState(EVERY);
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      const res = await fetch("/api/snapshot", { cache: "no-store" });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error || `Server answered ${res.status}`);
      setData(j);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      busy.current = false;
      setLoading(false);
      setNextIn(EVERY);
    }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(() => {
      setNextIn((n) => {
        if (n <= 1) {
          if (document.visibilityState === "visible") refresh();
          return EVERY;
        }
        return n - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [refresh]);

  return <DataCtx.Provider value={{ data, error, loading, refresh, nextIn }}>{children}</DataCtx.Provider>;
}

export const useData = () => useContext(DataCtx);
