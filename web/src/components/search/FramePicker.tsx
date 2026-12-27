'use client';

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { captureFrame, clock, type Picture } from '@/lib/frames';
import { ChevronIcon, MutedIcon, PauseIcon, PlayIcon, SearchIcon, VolumeIcon } from '../ui/Icons';
import { primaryButton } from '../ui/styles';
import FilmStrip, { type FilmStripHandle } from './FilmStrip';

const STEP_SECONDS = 0.1;

interface FramePickerProps {
  /** The video's address. */
  src: string;
  /** The post's link, or its other videos and photos to choose from. */
  heading: ReactNode;
  /** The time picked before, when coming back from a search. */
  startAt: number | null;
  onPick: (picture: Picture, seconds: number) => void;
  onChangeLink: () => void;
}

const roundButton = 'grid size-12 flex-none place-items-center rounded-full bg-surface-2 text-fg transition-colors hover:bg-line';

export default function FramePicker({ src, heading, startAt, onPick, onChangeLink }: FramePickerProps) {
  const video = useRef<HTMLVideoElement>(null);
  const strip = useRef<FilmStripHandle>(null);
  const waitingSeek = useRef<number | null>(null);
  const [size, setSize] = useState<{ duration: number; aspect: number } | null>(null);
  const [time, setTime] = useState(startAt ?? 0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [error, setError] = useState('');

  // Seeks queue up faster than video decodes while the film slides, so only the latest one is kept.
  const seek = useCallback((seconds: number) => {
    const element = video.current;
    if (!element) return;
    if (element.seeking) waitingSeek.current = seconds;
    else element.currentTime = seconds;
  }, []);

  const onSeeked = () => {
    const next = waitingSeek.current;
    waitingSeek.current = null;
    if (next !== null) seek(next);
  };

  const onMove = (seconds: number) => {
    setTime(seconds);
    if (video.current?.paused) seek(seconds);
  };

  useEffect(() => {
    if (!playing) return undefined;
    let request = 0;
    const follow = () => {
      if (video.current) strip.current?.moveTo(video.current.currentTime);
      request = requestAnimationFrame(follow);
    };
    request = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(request);
  }, [playing]);

  const pause = () => video.current?.pause();
  const togglePlay = () => {
    const element = video.current;
    if (!element) return;
    if (!element.paused) return pause();
    if (element.ended || element.duration - element.currentTime < 0.05) element.currentTime = 0;
    element.play().catch(() => setError('This video couldn’t start. Try loading it again.'));
  };
  const toggleSound = () => {
    if (video.current) video.current.muted = !video.current.muted;
  };
  const step = (seconds: number) => {
    pause();
    strip.current?.moveTo(time + seconds);
  };

  const pick = () => {
    pause();
    try {
      onPick(captureFrame(video.current!), time);
    } catch {
      setError('Couldn’t copy that frame. Take a screenshot and use Photo Search instead.');
    }
  };

  const soundLabel = muted ? 'Turn sound on' : 'Turn sound off';
  return (
    <section aria-label="Pick a frame" className="flex flex-col">
      {heading}

      {/* 474px is everything else on a phone screen (--more adds the row of a post's items), so the controls stay above the search button. */}
      <div className="grid min-h-[150px] place-items-center">
        <div className="relative">
          <video
            ref={video}
            src={src}
            crossOrigin="anonymous"
            muted={muted}
            playsInline
            preload="auto"
            onClick={togglePlay}
            onLoadedMetadata={({ currentTarget: { duration, videoWidth, videoHeight } }) => {
              setSize({ duration, aspect: videoWidth / videoHeight || 1 });
            }}
            onSeeked={onSeeked}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onVolumeChange={({ currentTarget }) => setMuted(currentTarget.muted)}
            onError={() => setError('This video couldn’t be opened. Check the link and load it again.')}
            className={cn('max-h-[clamp(150px,calc(100svh-474px-var(--more,0px)),560px)] max-w-full rounded-2xl bg-film sm:rounded-3xl', !size && 'invisible')}
          />
          {size && (
            <button
              type="button"
              onClick={toggleSound}
              aria-label={soundLabel}
              title={soundLabel}
              className="absolute right-2.5 bottom-2.5 grid size-11 place-items-center rounded-full bg-[#05060a]/70 text-white transition-colors hover:bg-[#05060a]/90"
            >
              {muted ? <MutedIcon size={20} /> : <VolumeIcon size={20} />}
            </button>
          )}
        </div>
      </div>

      <div className="@container -mx-4 mt-1 min-h-[148px] md:mx-0 md:overflow-hidden md:rounded-xl">
        {size && (
          <FilmStrip
            ref={strip}
            src={src}
            duration={size.duration}
            aspect={size.aspect}
            startAt={startAt}
            time={time}
            onMove={onMove}
            onGrab={pause}
          />
        )}
      </div>

      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
        <p className="text-[17px] font-semibold whitespace-nowrap tabular-nums">
          {clock(time, true)}
          {size && <span className="font-normal text-muted max-sm:hidden"> / {clock(size.duration, true)}</span>}
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={() => step(-STEP_SECONDS)} aria-label="Back a little" className={roundButton}><ChevronIcon size={22} className="rotate-180" /></button>
          <button type="button" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'} className={roundButton}>
            {playing ? <PauseIcon size={20} /> : <PlayIcon size={20} />}
          </button>
          <button type="button" onClick={() => step(STEP_SECONDS)} aria-label="Forward a little" className={roundButton}><ChevronIcon size={22} /></button>
        </div>
        <button type="button" onClick={onChangeLink} className="h-12 justify-self-end text-[15px] font-semibold whitespace-nowrap underline-offset-4 hover:underline">New link</button>
      </div>

      <p role="alert" className="mt-3 text-[15px] font-medium text-fg empty:hidden">{error}</p>
      <div className="sticky bottom-(--tab-bar-h) z-10 -mx-4 mt-2 bg-bg px-4 pt-2 pb-[calc(var(--tab-bump)+4px)] md:static md:mx-0 md:mt-5 md:p-0">
        <button type="button" onClick={pick} disabled={!size} className={cn(primaryButton, 'w-full')}>
          <SearchIcon size={20} />
          Search with this frame
        </button>
      </div>
    </section>
  );
}
