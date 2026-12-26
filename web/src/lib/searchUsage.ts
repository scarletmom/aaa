'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { apiRequest } from './api';
import { getSession, useHydrated, useSession } from './session';

/** Today's searches, as the server counts them. The server enforces the limit; this is only for showing it. */
export interface SearchUsage {
  unlimited: boolean;
  limit: number | null;
  used: number;
  remaining: number | null;
  resetsAt: string | null;
}

let usage: SearchUsage | null = null;
const listeners = new Set<() => void>();

export function setSearchUsage(next: SearchUsage | null) {
  usage = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Null until the server has answered. */
export function useSearchUsage(): SearchUsage | null {
  const hydrated = useHydrated();
  const session = useSession();
  const account = `${session?.id ?? ''}:${session?.role ?? ''}`;

  useEffect(() => {
    if (!hydrated) return undefined;
    let cancelled = false;
    apiRequest<SearchUsage>('/api/search/usage', { token: getSession()?.token })
      .then((loaded) => { if (!cancelled) setSearchUsage(loaded); }, () => {});
    return () => { cancelled = true; };
  }, [hydrated, account]);

  return useSyncExternalStore(subscribe, () => usage, () => null);
}
