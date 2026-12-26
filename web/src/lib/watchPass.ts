import { useSyncExternalStore } from 'react';
import { sessionIdOf } from './adFree';
import { ApiError, apiRequest } from './api';
import { getSession } from './session';

// The videos need a pass besides the account, given for one solved check and good for 15 minutes. All tabs share it.
const STORAGE_KEY = 'iplays-watch-pass';
// Counts it as over a little early, so a request sent at the last moment still arrives in time.
const EARLY_MS = 5 * 1000;

interface WatchPass {
  value: string;
  until: number;
  /** The sign-in it was given to. */
  sessionId: string;
}

let kept: WatchPass | null = null;
let endTimer: ReturnType<typeof setTimeout>;
const listeners = new Set<() => void>();

function read() {
  try { kept = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null') ?? kept; } catch { /* storage unavailable */ }
}

function usable(): WatchPass | null {
  const token = getSession()?.token;
  return kept && token && kept.until > Date.now() && kept.sessionId === sessionIdOf(token) ? kept : null;
}

function current(): WatchPass | null {
  // Another tab may have a newer one.
  if (!usable()) read();
  return usable();
}

function scheduleEnd() {
  clearTimeout(endTimer);
  const pass = current();
  if (pass) endTimer = setTimeout(announce, pass.until - Date.now() + 1);
}

function announce() {
  scheduleEnd();
  listeners.forEach((listener) => listener());
}

const onStorage = (event: StorageEvent) => {
  if (event.key !== STORAGE_KEY) return;
  kept = null;
  announce();
};

function subscribe(listener: () => void) {
  if (!listeners.size) {
    window.addEventListener('storage', onStorage);
    // A laptop's timers stop while it sleeps.
    document.addEventListener('visibilitychange', announce);
  }
  listeners.add(listener);
  scheduleEnd();
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    clearTimeout(endTimer);
    window.removeEventListener('storage', onStorage);
    document.removeEventListener('visibilitychange', announce);
  };
}

/** When the pass runs out (ms), or 0 without a usable one. */
export const useWatchPassEnd = () => useSyncExternalStore(subscribe, () => current()?.until ?? 0, () => 0);

/** Trades a solved check for a pass, which then replaces the one in use. */
export async function requestWatchPass(captcha: string, signal?: AbortSignal): Promise<void> {
  const token = getSession()?.token ?? '';
  const { pass, expiresIn } = await apiRequest<{ pass: string; expiresIn: number }>('/api/watch/pass', { method: 'POST', body: { captcha }, token, signal });
  kept = { value: pass, until: Date.now() + expiresIn * 1000 - EARLY_MS, sessionId: sessionIdOf(token) };
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(kept)); } catch { /* kept for this page only */ }
  announce();
}

function forget(value: string) {
  if (kept?.value !== value) return;
  kept = null;
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* storage unavailable */ }
  announce();
}

/** The pass, once there is one: WatchCheck asks for it on the page. */
function nextPass(): Promise<string> {
  return new Promise((resolve) => {
    const settle = () => {
      const pass = current();
      if (!pass) return false;
      resolve(pass.value);
      return true;
    };
    if (settle()) return;
    const stop = subscribe(() => { if (settle()) queueMicrotask(() => stop()); });
  });
}

/** Runs `send` with the pass, and once more with a new one if the server turns it down. */
export async function withWatchPass<T>(send: (pass: string) => Promise<T>): Promise<T> {
  const pass = await nextPass();
  try {
    return await send(pass);
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'captcha_needed') throw error;
    forget(pass);
    return send(await nextPass());
  }
}
