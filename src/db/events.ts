import { useCallback, useEffect, useRef, useState } from 'react';

/** Topics a write can touch; screens re-query when a topic they read changes. */
export type Topic = 'messages' | 'money' | 'reminders' | 'budgets' | 'settings' | 'blocked' | 'sync' | 'activity';

type Listener = (topics: Set<Topic>) => void;
const listeners = new Set<Listener>();

let pending: Set<Topic> | null = null;

/** Coalesces bursts of changes (a sync batch emits many) into one notification per tick. */
export function emit(...topics: Topic[]): void {
  if (!pending) {
    pending = new Set();
    setTimeout(() => {
      const t = pending!;
      pending = null;
      for (const l of [...listeners]) l(t);
    }, 0);
  }
  for (const t of topics) pending.add(t);
}

export function subscribe(l: Listener): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/**
 * Runs an async loader now and again whenever one of `topics` changes.
 * Keeps the previous value while reloading so lists do not flash.
 */
export function useLive<T>(
  loader: () => Promise<T>,
  deps: unknown[],
  topics: Topic[],
): { data: T | undefined; loading: boolean; reload: () => void; error: unknown } {
  const [data, setData] = useState<T | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const seq = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(loader, deps);

  const reload = useCallback(() => {
    const my = ++seq.current;
    setLoading(true);
    load().then(
      (v) => {
        if (my !== seq.current) return;
        setData(v);
        setError(null);
        setLoading(false);
      },
      (e) => {
        if (my !== seq.current) return;
        setError(e);
        setLoading(false);
        console.warn('[pawket] query failed', e);
      },
    );
  }, [load]);

  useEffect(() => {
    reload();
    const topicSet = new Set(topics);
    return subscribe((changed) => {
      for (const t of changed) {
        if (topicSet.has(t)) {
          reload();
          return;
        }
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload, topics.join(',')]);

  return { data, loading, reload, error };
}
