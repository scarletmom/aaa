'use client';

import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import { type Clip, loadClip, searchFrame } from '@/lib/finder';
import type { Picture } from '@/lib/frames';
import { parseInstagramLink } from '@/lib/instagramLink';
import { currentOwner, forgetSearch, keepSearch, onSearchesForgotten, readSearch } from '@/lib/keptSearch';
import { SearchIcon } from '../ui/Icons';
import Intro from '../ui/Intro';
import LinkBox from '../ui/LinkBox';
import BouncingStrip from './BouncingStrip';
import FramePicker from './FramePicker';
import ImagePicker from './ImagePicker';
import LimitCard from './LimitCard';
import PostMedia from './PostMedia';
import SearchView from './SearchView';
import UsageNote from './UsageNote';
import { type SearchError, searchError, useSearch } from './useSearch';

interface Source {
  link: string;
  clip: Clip | null;
  /** Which of the clip's videos and photos is open. */
  mediaIndex: number;
  frameTime: number | null;
}

/** Instagram link → the reel or post → a frame or photo of it → videos with that picture. */
export default function VideoSearch() {
  const [link, setLink] = useState('');
  const [clip, setClip] = useState<Clip | null>(null);
  const [mediaIndex, setMediaIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<SearchError | null>(null);
  const [frameTime, setFrameTime] = useState<number | null>(null);
  const request = useRef<AbortController | null>(null);
  const clipId = clip?.id ?? '';
  const findFrame = useCallback((frame: Blob, signal: AbortSignal) => searchFrame(clipId, frame, signal), [clipId]);
  const { search, start, pick, clear } = useSearch<Source>('video', findFrame, { link, clip, mediaIndex, frameTime });

  /** With `resume`, a reload on the way loads the link again. */
  const load = useCallback(async (url: string, resume = false) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLink(url);
    setClip(null);
    setMediaIndex(0);
    setFrameTime(null);
    setFailure(null);
    setLoading(true);
    clear();
    const keep = (source: Source) => { if (resume) keepSearch('video', { owner: currentOwner(), search: null, source }); };
    keep({ link: url, clip: null, mediaIndex: 0, frameTime: null });
    try {
      const loaded = await loadClip(url, controller.signal);
      if (controller.signal.aborted) return;
      setClip(loaded);
      keep({ link: url, clip: loaded, mediaIndex: 0, frameTime: null });
    } catch (error) {
      if (controller.signal.aborted) return;
      forgetSearch('video');
      setFailure(searchError(error));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [clear]);
  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    const source = readSearch<Source>('video')?.source;
    if (source?.clip) {
      setLink(source.link);
      setClip(source.clip);
      setMediaIndex(source.mediaIndex);
      setFrameTime(source.frameTime);
    } else if (source) load(source.link, true);
    return onSearchesForgotten(() => {
      request.current?.abort();
      setLoading(false);
      setLink('');
      setClip(null);
      setFrameTime(null);
    });
  }, [load]);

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

  const pickFrame = (picture: Picture, seconds: number | null) => {
    setFrameTime(seconds);
    start(picture);
  };

  const media = clip?.media[mediaIndex];
  if (search) {
    const expired = search.error?.code === 'clip_expired';
    return (
      <SearchView
        search={search}
        backLabel={media?.type === 'image' ? 'Change photo' : 'Change frame'}
        onBack={clear}
        onPick={pick}
        // The clip is only kept for a while; loading the same link again is free.
        onRetry={() => (expired ? load(link) : start(search.picture))}
      />
    );
  }
  if (clip && media) {
    const several = clip.media.length > 1;
    const choose = (index: number) => {
      setMediaIndex(index);
      setFrameTime(null);
    };
    const picker = {
      src: media.url,
      heading: several
        ? <PostMedia media={clip.media} selected={mediaIndex} onSelect={choose} />
        : <p className="mb-3 truncate text-center text-[15px] text-muted">{clip.link.replace(/^https:\/\/www\./, '').replace(/\/$/, '')}</p>,
      onChangeLink: () => {
        clear();
        setClip(null);
      },
    };
    return (
      <div style={several ? { '--more': '50px' } as CSSProperties : undefined}>
        {media.type === 'video'
          ? <FramePicker key={media.url} {...picker} startAt={frameTime} onPick={pickFrame} />
          : <ImagePicker key={media.url} {...picker} onPick={(picture) => pickFrame(picture, null)} />}
      </div>
    );
  }

  return (
    <>
      <Intro title="Find the full video behind a clip">Paste an Instagram reel or post link, then pick the frame or photo to search with.</Intro>
      {failure?.code === 'daily_limit' ? (
        <LimitCard onSignedIn={() => load(link, true)} />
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
            action={loading ? 'Getting the post…' : <><SearchIcon size={20} />Find video</>}
          />
          <UsageNote />
        </>
      )}
      <div className="-mx-4 mt-8 sm:mt-12 md:mx-0 md:overflow-hidden md:rounded-xl"><BouncingStrip /></div>
    </>
  );
}
