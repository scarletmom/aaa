'use client';

import { useCallback, useEffect, useState } from 'react';
import { type Picture, shrinkPicture } from '@/lib/frames';

const KEY = 'iplays-recent-pictures';
const LIMIT = 6;
const STORED_SIZE = 480;

const isPicture = (value: unknown): value is Picture => {
  const { src, width, height } = (value ?? {}) as Partial<Picture>;
  return typeof src === 'string' && src.startsWith('data:image/') && Number(width) > 0 && Number(height) > 0;
};

function read(): Picture[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(stored) ? stored.filter(isPicture).slice(0, LIMIT) : [];
  } catch {
    return [];
  }
}

function write(pictures: Picture[]) {
  try { localStorage.setItem(KEY, JSON.stringify(pictures)); } catch { /* storage full or unavailable */ }
}

/** The last pictures searched with, kept in this browser only. */
export function useRecentPictures() {
  const [recent, setRecent] = useState<Picture[]>([]);
  useEffect(() => setRecent(read()), []);

  const remember = useCallback(async (picture: Picture) => {
    const small = await shrinkPicture(picture, STORED_SIZE).catch(() => null);
    if (!small) return;
    const next = [small, ...read().filter((other) => other.src !== small.src && other.src !== picture.src)].slice(0, LIMIT);
    write(next);
    setRecent(next);
  }, []);

  const forget = useCallback(() => {
    write([]);
    setRecent([]);
  }, []);

  return { recent, remember, forget };
}
