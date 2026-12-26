'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/api';
import type { VideoMatch } from '@/lib/finder';
import { type Picture, pictureBlob } from '@/lib/frames';

export interface SearchError {
  message: string;
  code?: string;
}

export interface Search {
  picture: Picture;
  status: 'searching' | 'done';
  matches: VideoMatch[];
  error?: SearchError;
}

export const searchError = (error: unknown): SearchError =>
  (error instanceof ApiError ? { message: error.message, code: error.code } : { message: 'Something went wrong. Please try again.' });

/** One page's search by picture. Starting another or clearing it cancels the one in flight. */
export function useSearch(find: (picture: Blob, signal: AbortSignal) => Promise<VideoMatch[]>) {
  const [search, setSearch] = useState<Search | null>(null);
  const request = useRef<AbortController | null>(null);

  const clear = useCallback(() => {
    request.current?.abort();
    setSearch(null);
  }, []);

  const start = useCallback(async (picture: Picture) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setSearch({ picture, status: 'searching', matches: [] });
    try {
      const matches = await find(await pictureBlob(picture), controller.signal);
      if (!controller.signal.aborted) setSearch({ picture, status: 'done', matches });
    } catch (error) {
      if (!controller.signal.aborted) setSearch({ picture, status: 'done', matches: [], error: searchError(error) });
    }
  }, [find]);

  useEffect(() => () => request.current?.abort(), []);

  return { search, start, clear };
}
