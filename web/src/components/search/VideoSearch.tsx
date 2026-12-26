'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { type Clip, loadClip, searchFrame } from '@/lib/finder';
import type { Picture } from '@/lib/frames';
import { parseInstagramLink } from '@/lib/instagramLink';
import { SearchIcon } from '../ui/Icons';
import Intro from '../ui/Intro';
import LinkBox from '../ui/LinkBox';
import BouncingStrip from './BouncingStrip';
import FramePicker from './FramePicker';
import LimitCard from './LimitCard';
import SearchView from './SearchView';
import UsageNote from './UsageNote';
import { type SearchError, searchError, useSearch } from './useSearch';

/** Instagram link → the clip → a frame of it → videos with that picture. */
export default function VideoSearch() {
  const [link, setLink] = useState('');
  const [clip, setClip] = useState<Clip | null>(null);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<SearchError | null>(null);
  const [frameTime, setFrameTime] = useState<number | null>(null);
  const request = useRef<AbortController | null>(null);
  const clipId = clip?.id ?? '';
  const { search, start, clear } = useSearch(useCallback((frame: Blob, signal: AbortSignal) => searchFrame(clipId, frame, signal), [clipId]));

  const load = useCallback(async (url: string) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLink(url);
    setClip(null);
    setFrameTime(null);
    setFailure(null);
    setLoading(true);
    clear();
    try {
      const loaded = await loadClip(url, controller.signal);
      if (!controller.signal.aborted) setClip(loaded);
    } catch (error) {
      if (!controller.signal.aborted) setFailure(searchError(error));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [clear]);
  useEffect(() => () => request.current?.abort(), []);

  const submit = (text: string) => {
    const result = parseInstagramLink(text);
    if ('url' in result) load(result.url);
    else setFailure({ message: result.error });
  };

  // A link pasted anywhere on the page.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (event.target instanceof HTMLInputElement) return;
      const pasted = parseInstagramLink(event.clipboardData?.getData('text') ?? '');
      if ('url' in pasted) load(pasted.url);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [load]);

  const pickFrame = (picture: Picture, seconds: number) => {
    setFrameTime(seconds);
    start(picture);
  };

  if (search) {
    const expired = search.error?.code === 'clip_expired';
    return (
      <SearchView
        search={search}
        backLabel="Change frame"
        onBack={clear}
        // The clip is only kept for a while; loading the same link again is free.
        onRetry={() => (expired ? load(link) : start(search.picture))}
      />
    );
  }
  if (clip) return <FramePicker key={clip.id} clip={clip} startAt={frameTime} onPick={pickFrame} onChangeLink={() => setClip(null)} />;

  return (
    <>
      <Intro title="Find the full video behind a clip">Paste an Instagram link, then pick the frame to search with.</Intro>
      {failure?.code === 'daily_limit' ? (
        <LimitCard onSignedIn={() => load(link)} />
      ) : (
        <>
          <LinkBox
            id="clip-link"
            label="Instagram link"
            placeholder="instagram.com/reel/…"
            value={link}
            onChange={(value) => {
              setLink(value);
              setFailure(null);
            }}
            onSubmit={submit}
            busy={loading}
            error={failure?.message}
            action={loading ? 'Getting the video…' : <><SearchIcon size={20} />Find video</>}
          />
          <UsageNote />
        </>
      )}
      <div className="-mx-4 mt-8 sm:mt-12 md:mx-0 md:overflow-hidden md:rounded-xl"><BouncingStrip /></div>
    </>
  );
}
