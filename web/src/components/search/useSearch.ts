'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/api';
import type { VideoMatch } from '@/lib/finder';
import { type Picture, pictureBlob } from '@/lib/frames';
import { currentOwner, forgetSearch, keepSearch, onSearchesForgotten, readSearch, type Search, type SearchPage } from '@/lib/keptSearch';

export type { Search };
export type SearchError = NonNullable<Search['error']>;

export const searchError = (error: unknown): SearchError =>
  (error instanceof ApiError ? { message: error.message, code: error.code } : { message: 'Something went wrong. Please try again.' });

/**
 * One page's search by picture. Starting another or clearing it cancels the one in flight. A finished one is kept with
 * `source`, what its picture came from, and is back after a reload.
 */
export function useSearch<Source = null>(page: SearchPage, find: (picture: Blob, signal: AbortSignal) => Promise<VideoMatch[]>, source: Source) {
  const [search, setSearch] = useState<Search | null>(null);
  const request = useRef<AbortController | null>(null);
  const latestSource = useRef(source);
  useEffect(() => { latestSource.current = source; });

  const clear = useCallback(() => {
    request.current?.abort();
    forgetSearch(page);
    setSearch(null);
  }, [page]);

  /** With `resume`, a reload on the way runs the search again. */
  const start = useCallback(async (picture: Picture, resume = false) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const owner = currentOwner();
    const searching: Search = { picture, status: 'searching', matches: [] };
    setSearch(searching);
    if (resume) keepSearch(page, { owner, search: searching, source: latestSource.current });
    else forgetSearch(page);
    try {
      const matches = await find(await pictureBlob(picture), controller.signal);
      if (controller.signal.aborted) return;
      const done: Search = { picture, status: 'done', matches };
      setSearch(done);
      keepSearch(page, { owner: owner || currentOwner(), search: done, source: latestSource.current });
    } catch (error) {
      if (controller.signal.aborted) return;
      forgetSearch(page);
      setSearch({ picture, status: 'done', matches: [], error: searchError(error) });
    }
  }, [page, find]);

  /** Puts a match in the player. Kept at once, as signing in may reload the page right after. */
  const pick = useCallback((match: VideoMatch) => {
    setSearch((current) => current && { ...current, picked: match.id });
    const kept = readSearch<Source>(page);
    if (kept?.search) keepSearch(page, { ...kept, search: { ...kept.search, picked: match.id } });
  }, [page]);

  const starting = useRef(start);
  useEffect(() => { starting.current = start; }, [start]);
  useEffect(() => {
    const kept = readSearch(page)?.search;
    if (kept?.status === 'searching') starting.current(kept.picture, true);
    else if (kept) setSearch(kept);
    return onSearchesForgotten(clear);
  }, [page, clear]);
  useEffect(() => () => request.current?.abort(), []);

  return { search, start, pick, clear };
}
