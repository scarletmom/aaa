'use client';

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { keepsTap } from '@/lib/ads';
import { formatCount, formatViews, shortUrl } from '@/lib/format';
import { getSession } from '@/lib/session';
import { shareUrl } from '@/lib/shareLink';
import { useCopyLink } from '@/lib/useCopyLink';
import { isLockedShort, recordShortView, type CatalogVideo } from '@/lib/videos';
import { cn } from '@/lib/cn';
import {
  CheckIcon,
  ChevronIcon,
  CrownIcon,
  ExitFullscreenIcon,
  EyeIcon,
  FullscreenIcon,
  LinkIcon,
  LockIcon,
  MutedIcon,
  PlayIcon,
  VolumeIcon,
} from '../ui/Icons';
import { useUpgrade } from '../checkout/UpgradeProvider';
import { proButton } from '../ui/styles';
import { useStreamSource } from './useStreamSource';
import { ChannelAvatar } from './VideoCard';

// Neighbours keep a loaded <video>, so the next swipe starts without a wait.
const PRELOAD_DISTANCE = 1;
// Distance a wheel or trackpad gesture travels, in total, before it moves to the next short.
const WHEEL_STEP_DISTANCE = 40;
// A trackpad keeps firing wheel events while its momentum fades; one gesture should move one short.
const WHEEL_GESTURE_GAP_MS = 250;
// A swipe made while the last one's momentum is still fading shows up as a jump in speed.
const WHEEL_NEW_SWIPE_RATIO = 1.5;
const WHEEL_NEW_SWIPE_MIN_MS = 300;

const startingFrom = (shorts: CatalogVideo[], id: string) => {
  const at = Math.max(0, shorts.findIndex((v) => v.id === id));
  return [...shorts.slice(at), ...shorts.slice(0, at)];
};

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

interface ShortsFeedProps {
  /** Every short; the ones locked for this viewer show their poster and the way to Pro. */
  shorts: CatalogVideo[];
  startId: string;
}

/** Full-height, one-at-a-time Shorts player. It loops through the shorts for as long as the viewer scrolls. */
export default function ShortsFeed({ shorts, startId }: ShortsFeedProps) {
  const [cycle] = useState(() => startingFrom(shorts, startId));
  const [count, setCount] = useState(cycle.length * 2);
  const [current, setCurrent] = useState(0);
  const [muted, setMuted] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef(current);
  // iPhones can't put a page element full screen, so the button only shows where it works.
  const [canFullscreen] = useState(() => document.fullscreenEnabled);
  const [fullscreen, setFullscreen] = useState(false);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else sectionRef.current?.requestFullscreen().catch(() => {});
  }, []);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === sectionRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const viewed = useRef(new Set<string>());

  const shortAt = (index: number) => cycle[index % cycle.length];
  const currentShort = shortAt(current);
  const currentShortId = currentShort.id;
  const currentLocked = isLockedShort(currentShort);

  // One view per short each time the feed is opened, however often the loop comes back round to it.
  useEffect(() => {
    if (currentLocked || viewed.current.has(currentShortId)) return;
    viewed.current.add(currentShortId);
    recordShortView(currentShortId, getSession()?.token ?? '').catch(() => {});
  }, [currentShortId, currentLocked]);

  const goTo = useCallback((index: number) => {
    if (index < 0) return;
    feedRef.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  useEffect(() => {
    const feed = feedRef.current;
    if (!feed) return;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) setCurrent(Number((entry.target as HTMLElement).dataset.index));
      }
    }, { root: feed, threshold: 0.6 });
    feed.querySelectorAll('[data-index]').forEach((slide) => observer.observe(slide));
    return () => observer.disconnect();
  }, [count]);

  useEffect(() => {
    currentRef.current = current;
    if (current >= count - cycle.length) setCount((total) => total + cycle.length);
  }, [current, count, cycle.length]);

  useEffect(() => {
    // The unpatched method, so Next.js doesn't re-render the page on every swipe (it reloaded the playing short).
    History.prototype.replaceState.call(window.history, window.history.state, '', shortUrl(currentShortId));
  }, [currentShortId]);

  useEffect(() => {
    const feed = feedRef.current;
    if (!feed) return;
    let lastWheel = 0;
    let lastSpeed = 0;
    let lastStep = 0;
    let travelled = 0;
    let stepped = false;

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const scale = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? feed.clientHeight : 1;
      const delta = event.deltaY * scale;
      const speed = Math.abs(delta);
      const newGesture = event.timeStamp - lastWheel > WHEEL_GESTURE_GAP_MS
        || (stepped && event.timeStamp - lastStep > WHEEL_NEW_SWIPE_MIN_MS && speed > lastSpeed * WHEEL_NEW_SWIPE_RATIO + 2);
      if (newGesture) {
        stepped = false;
        travelled = 0;
      }
      lastWheel = event.timeStamp;
      lastSpeed = speed;
      if (stepped) return;
      travelled += delta;
      if (Math.abs(travelled) < WHEEL_STEP_DISTANCE) return;
      stepped = true;
      lastStep = event.timeStamp;
      goTo(currentRef.current + Math.sign(travelled));
    };

    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'm') setMuted((value) => !value);
      if (event.key === 'f' && document.fullscreenEnabled) toggleFullscreen();
      const step = { ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      goTo(currentRef.current + step);
    };

    feed.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKey);
    return () => {
      feed.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
    };
  }, [goTo, toggleFullscreen]);

  return (
    <section ref={sectionRef} aria-label="Shorts" className={cn('relative -mx-4 md:mx-0', fullscreen && 'bg-black')}>
      <div
        ref={feedRef}
        className={cn(
          'no-scrollbar snap-y snap-mandatory overflow-y-auto overscroll-contain',
          fullscreen ? 'h-svh' : 'h-[calc(100svh-9.25rem)] max-md:h-[calc(100svh-var(--header-h)-0.5rem-var(--tab-bar-h)-var(--tab-bump))]',
        )}
      >
        {Array.from({ length: count }, (_, index) => (
          <ShortSlide
            key={index}
            index={index}
            video={shortAt(index)}
            near={Math.abs(index - current) <= PRELOAD_DISTANCE}
            playing={index === current}
            muted={muted}
            onMutedChange={setMuted}
            fullscreen={fullscreen}
            onFullscreen={canFullscreen ? toggleFullscreen : undefined}
          />
        ))}
      </div>

      <div className="absolute top-1/2 right-0 hidden -translate-y-1/2 flex-col gap-3 md:flex">
        <NavButton label="Previous short" className="-rotate-90" disabled={current === 0} onClick={() => goTo(current - 1)} />
        <NavButton label="Next short" className="rotate-90" disabled={current >= count - 1} onClick={() => goTo(current + 1)} />
      </div>
    </section>
  );
}

function NavButton({ label, className, disabled = false, onClick }: { label: string; className: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-12 place-items-center rounded-full bg-surface text-fg transition-colors hover:bg-surface-2 disabled:opacity-40"
    >
      <ChevronIcon size={22} className={className} />
    </button>
  );
}

/** In place of the player when a short is for Pro and this viewer can't play it. */
function LockedShortOffer() {
  const upgrade = useUpgrade();
  return (
    <div className="absolute inset-0 grid place-items-center bg-black/45 px-6 text-center">
      <div className="flex flex-col items-center">
        <span className="grid size-14 place-items-center rounded-full bg-marker text-marker-ink shadow-lg shadow-black/40">
          <LockIcon size={24} />
        </span>
        <p className="mt-3 text-[17px] leading-tight font-bold">This short is for Pro</p>
        <button type="button" onClick={upgrade} className={cn(proButton, 'mt-4')}>
          <CrownIcon size={16} />
          Get Pro to watch
        </button>
      </div>
    </div>
  );
}

interface ShortSlideProps {
  index: number;
  video: CatalogVideo;
  near: boolean;
  playing: boolean;
  muted: boolean;
  onMutedChange: (muted: boolean) => void;
  fullscreen: boolean;
  /** Missing where the browser can't go full screen. */
  onFullscreen?: () => void;
}

function ShortSlide({ index, video, near, playing, muted, onMutedChange, fullscreen, onFullscreen }: ShortSlideProps) {
  const locked = isLockedShort(video);
  return (
    <article data-index={index} aria-label={video.title} className="flex h-full snap-start snap-always justify-center sm:pb-4">
      <div className="relative h-full w-full overflow-hidden bg-black text-white sm:aspect-[9/16] sm:w-auto sm:max-w-full sm:rounded-2xl">
        {near && !locked ? (
          <ShortVideo video={video} playing={playing} muted={muted} onMutedChange={onMutedChange} />
        ) : (
          video.poster && <img src={video.poster} alt="" loading={near ? 'eager' : 'lazy'} decoding="async" className="size-full object-contain" />
        )}
        {locked && <LockedShortOffer />}

        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent pt-16 pr-18 pb-6 pl-4">
          {video.channel && (
            <p className="flex items-center gap-2.5 text-[14.5px] font-semibold">
              <ChannelAvatar name={video.channel} className="size-8 bg-white/90! text-[11px] text-black!" />
              {video.channel}
            </p>
          )}
          <h2 className="mt-2.5 line-clamp-2 text-[15px] leading-[1.35] font-semibold">{video.title}</h2>
        </div>

        <div className="absolute right-2 bottom-6 flex flex-col items-center gap-4 drop-shadow-[0_1px_3px_rgb(0_0_0/0.6)]">
          {video.views !== null && (
            <p className="flex flex-col items-center gap-1 text-[13px] font-semibold tabular-nums">
              <EyeIcon size={30} />
              <span aria-hidden="true">{formatCount(video.views)}</span>
              <span className="sr-only">{formatViews(video.views)}</span>
            </p>
          )}
          {video.shareCode && <ShareShortButton code={video.shareCode} />}
          {!locked && (
            <RailButton label={muted ? 'Unmute' : 'Mute'} pressed={muted} onClick={() => onMutedChange(!muted)}>
              {muted ? <MutedIcon size={30} /> : <VolumeIcon size={30} />}
            </RailButton>
          )}
          {onFullscreen && (
            <RailButton label={fullscreen ? 'Exit full screen' : 'Full screen'} onClick={onFullscreen}>
              {fullscreen ? <ExitFullscreenIcon size={28} /> : <FullscreenIcon size={28} />}
            </RailButton>
          )}
        </div>
      </div>
    </article>
  );
}

/** Copies the short's short address. */
function ShareShortButton({ code }: { code: string }) {
  const { copied, copy } = useCopyLink();
  return (
    <button type="button" {...keepsTap} onClick={() => copy(shareUrl(code))} className="group flex min-w-12 flex-col items-center text-[13px] font-semibold">
      <span className="grid size-12 place-items-center rounded-full transition-colors group-hover:bg-white/15">
        {copied ? <CheckIcon size={30} /> : <LinkIcon size={30} />}
      </span>
      <span aria-live="polite">{copied ? 'Copied' : 'Share'}</span>
    </button>
  );
}

function RailButton({ label, pressed, onClick, children }: { label: string; pressed?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className="grid size-12 place-items-center rounded-full transition-colors hover:bg-white/15"
    >
      {children}
    </button>
  );
}

interface ShortVideoProps {
  video: CatalogVideo;
  playing: boolean;
  muted: boolean;
  onMutedChange: (muted: boolean) => void;
}

function ShortVideo({ video, playing, muted, onMutedChange }: ShortVideoProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const { failed, retry, attached } = useStreamSource(videoRef, video.sources);
  // Only a tap or a refused autoplay shows the play button, not the moment before a swiped-to short starts.
  const [showPlayButton, setShowPlayButton] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted]);

  useEffect(() => {
    const element = videoRef.current;
    if (!element || !attached) return;
    if (!playing) {
      // Rewinding waits until it plays again: a jump back now would flash while it's still sliding out of view.
      element.pause();
      return;
    }
    if (element.currentTime > 0) element.currentTime = 0;
    element.play().catch((error: DOMException) => {
      if (error.name !== 'NotAllowedError') return;
      // Browsers refuse sound without a recent tap, so start muted like Shorts and Reels do.
      element.muted = true;
      onMutedChange(true);
      element.play().catch(() => setShowPlayButton(true));
    });
  }, [playing, attached, onMutedChange]);

  const togglePlay = () => {
    const element = videoRef.current;
    if (!element) return;
    if (element.paused) element.play().catch(() => {});
    else {
      element.pause();
      setShowPlayButton(true);
    }
  };

  return (
    <>
      <video
        ref={videoRef}
        loop
        playsInline
        preload="auto"
        poster={video.poster || undefined}
        onClick={togglePlay}
        onPlay={() => setShowPlayButton(false)}
        onTimeUpdate={(event) => {
          const { currentTime, duration } = event.currentTarget;
          setProgress(duration ? currentTime / duration : 0);
        }}
        className="size-full cursor-pointer object-contain"
      />

      {playing && showPlayButton && !failed && (
        <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-1/2 grid size-16 -translate-1/2 place-items-center rounded-full bg-black/55">
          <PlayIcon size={28} className="ml-1" />
        </span>
      )}

      <span className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25">
        <span className="block h-full bg-marker" style={{ width: `${progress * 100}%` }} />
      </span>

      {failed && (
        <div role="alert" className="absolute inset-0 grid place-content-center gap-3 bg-black/85 px-6 text-center">
          <p className="text-[15px] font-semibold">This short can’t be played right now.</p>
          <button type="button" onClick={retry} className="mx-auto h-11 rounded-xl bg-white px-5 text-[15px] font-semibold text-black hover:bg-white/85">
            Try again
          </button>
        </div>
      )}
    </>
  );
}
