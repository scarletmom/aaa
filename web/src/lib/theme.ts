'use client';

import { useSyncExternalStore } from 'react';

const THEME_KEY = 'ledger-theme';
const listeners = new Set<() => void>();

const isDarkNow = () => document.documentElement.getAttribute('data-theme') === 'dark';

function toggle() {
  const next = isDarkNow() ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  try { localStorage.setItem(THEME_KEY, next); } catch { /* storage unavailable */ }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The theme is set by a <head> script before React runs, so it reads as light until the page has hydrated. */
export const useTheme = () => ({ isDark: useSyncExternalStore(subscribe, isDarkNow, () => false), toggle });
