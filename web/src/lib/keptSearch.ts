import type { VideoMatch } from './finder';
import type { Picture } from './frames';
import { getSession, SESSION_KEY } from './session';

// Signing in can reload the page (the only way to stop ads for a Pro) or lead through the sign-in page, so each search
// page's last search is kept for this tab, together with the account it belongs to.
const STORAGE_KEYS = { video: 'iplays-video-search', photo: 'iplays-photo-search' };
export type SearchPage = keyof typeof STORAGE_KEYS;

export interface Search {
  picture: Picture;
  status: 'searching' | 'done';
  matches: VideoMatch[];
  /** The id of the match being watched. */
  picked?: string;
  error?: { message: string; code?: string };
}

interface Kept<Source> {
  /** An account's id, or '' while the visitor is a guest. */
  owner: string;
  /** Still "searching" when it has to run again. */
  search: Search | null;
  /** What the picture was taken from, in the page's own shape. */
  source: Source;
}

const listeners = new Set<() => void>();
let account = '';

export const currentOwner = () => getSession()?.id ?? '';

function drop(page: SearchPage) {
  try { sessionStorage.removeItem(STORAGE_KEYS[page]); } catch { /* storage unavailable */ }
}

/** The page's kept search, unless it belongs to an account that isn't signed in now. */
export function readSearch<Source>(page: SearchPage): Kept<Source> | null {
  let kept: Kept<Source> | null = null;
  try { kept = JSON.parse(sessionStorage.getItem(STORAGE_KEYS[page]) || 'null'); } catch { /* storage unavailable */ }
  if (!kept?.owner || kept.owner === currentOwner()) return kept;
  drop(page);
  return null;
}

export function keepSearch<Source>(page: SearchPage, kept: Kept<Source>) {
  // An older search must not come back in place of one that didn't fit.
  drop(page);
  try { sessionStorage.setItem(STORAGE_KEYS[page], JSON.stringify(kept)); } catch { /* kept on screen only */ }
}

export const forgetSearch = drop;

/** Drops every search, on screen too: whoever comes next must not see them. */
export function forgetSearches() {
  account = '';
  drop('video');
  drop('photo');
  listeners.forEach((listener) => listener());
}

export function onSearchesForgotten(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Gives a guest's searches to the account that just signed in, and drops another account's. */
export function claimSearches(id: string) {
  if (account && account !== id) forgetSearches();
  account = id;
  for (const page of ['video', 'photo'] as const) {
    const kept = readSearch(page);
    if (kept && !kept.owner) keepSearch(page, { ...kept, owner: id });
  }
}

/** Drops the searches when another tab signs out. A session that ended by itself keeps them for signing in again. */
export function watchForSignOut() {
  const onStorage = (event: StorageEvent) => {
    if ((event.key === SESSION_KEY || event.key === null) && !getSession()) forgetSearches();
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}
