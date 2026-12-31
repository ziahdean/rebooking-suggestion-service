import { useCallback, useEffect, useRef, useState } from "react";
import { getQueue, getSuggestion, type PageBooking } from "./service.ts";

const AT_ONCE = 2;
const without = <T,>(set: Set<T>, x: T) => new Set([...set].filter((y) => y !== x));

/**
 * Loads the list in one call, then asks the service for a suggestion on every row that has none.
 * The opened booking goes first. A row that fails stops there, with its error, until the agent retries.
 */
export function useWaitingList(openId: string | null) {
  const [rows, setRows] = useState<PageBooking[] | null>(null);
  const [demo, setDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState<Map<string, string>>(new Map());
  const latest = useRef(0);

  const refresh = useCallback(async (): Promise<PageBooking[] | null> => {
    const mine = ++latest.current;
    try {
      const q = await getQueue();
      if (mine === latest.current) {
        setRows(q.bookings);
        setDemo(q.demo);
        setError(null);
      }
      return q.bookings;
    } catch (e) {
      if (mine === latest.current) setError((e as Error).message);
      return null;
    }
  }, []);

  const ask = useCallback(async (id: string) => {
    setAsking((s) => new Set(s).add(id));
    setFailed((m) => new Map([...m].filter(([k]) => k !== id)));
    try {
      const { page_row } = await getSuggestion(id);
      setRows((r) => r && r.map((x) => (x.booking_id === id ? page_row : x)));
      if (!page_row.suggestion) throw new Error("The flights changed while this was being worked out.");
    } catch (e) {
      setFailed((m) => new Map(m).set(id, (e as Error).message));
    } finally {
      setAsking((s) => without(s, id));
    }
  }, []);

  const drop = useCallback((id: string) => setRows((r) => r && r.filter((x) => x.booking_id !== id)), []);

  useEffect(() => void refresh(), [refresh]);

  useEffect(() => {
    if (!rows || asking.size >= AT_ONCE) return;
    const todo = rows.filter((r) => !r.suggestion && !asking.has(r.booking_id) && !failed.has(r.booking_id));
    const next = todo.find((r) => r.booking_id === openId) ?? todo[0];
    if (next) void ask(next.booking_id);
  }, [rows, asking, failed, openId, ask]);

  return { rows, demo, error, asking, failed, refresh, ask, drop };
}
