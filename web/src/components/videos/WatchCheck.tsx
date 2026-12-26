'use client';

import Link from 'next/link';
import { type RefObject, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useAdsHeld, useHoldAds } from '@/lib/ads';
import { ApiError } from '@/lib/api';
import { checkInCorner, solveCheck } from '@/lib/captcha';
import { renewSession } from '@/lib/renewSession';
import { requestWatchPass, useWatchPassEnd } from '@/lib/watchPass';
import { ShieldIcon } from '../ui/Icons';
import Modal from '../ui/Modal';
import { primaryButton } from '../ui/styles';

const RENEW_BEFORE_MS = 2 * 60 * 1000;
const RETRY_MS = 20 * 1000;

const onVisibility = (listener: () => void) => {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
};
const usePageVisible = () => useSyncExternalStore(onVisibility, () => !document.hidden, () => false);

/** The videos on the page and in the site's own player frames, and the frames of other sites, which can't be paused. */
function playersIn(root: ParentNode): { videos: HTMLVideoElement[]; foreign: HTMLIFrameElement[] } {
  const videos = [...root.querySelectorAll('video')];
  const foreign: HTMLIFrameElement[] = [];
  for (const frame of root.querySelectorAll('iframe')) {
    if (!frame.contentDocument) {
      foreign.push(frame);
      continue;
    }
    const inner = playersIn(frame.contentDocument);
    videos.push(...inner.videos);
    foreign.push(...inner.foreign);
  }
  return { videos, foreign };
}

function isPlaying(root: ParentNode): boolean {
  const { videos, foreign } = playersIn(root);
  return foreign.length > 0 || videos.some((video) => !video.paused);
}

/** Stops everything that plays in `root` and returns what starts it again. */
function pausePlayback(root: ParentNode): () => void {
  const { videos, foreign } = playersIn(root);
  const paused = videos.filter((video) => !video.paused);
  paused.forEach((video) => video.pause());
  const emptied = foreign.map((frame) => ({ frame, src: frame.src }));
  emptied.forEach(({ frame }) => { frame.src = 'about:blank'; });
  return () => {
    // One that has left the page would play on unseen.
    paused.filter((video) => video.isConnected).forEach((video) => { video.play().catch(() => {}); });
    emptied.forEach(({ frame, src }) => { frame.src = src; });
  };
}

function Check() {
  const box = useRef<HTMLDivElement>(null);
  const [asked, setAsked] = useState(false);
  const [problem, setProblem] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!box.current) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const run = async (container: HTMLElement) => {
      const captcha = await solveCheck(container, { signal, onAsk: () => setAsked(true) });
      setAsked(false);
      await requestWatchPass(captcha, signal);
    };
    run(box.current).catch((error) => {
      if (signal.aborted) return;
      // The sign-in may have ended meanwhile; this signs out here too and says why.
      if (error instanceof ApiError && error.status === 401) renewSession();
      setAsked(false);
      setProblem(error instanceof ApiError ? error.message : 'Something went wrong. Please try again.');
    });
    return () => controller.abort();
  }, [attempt]);

  const retry = () => {
    setProblem('');
    setAttempt((count) => count + 1);
  };

  return (
    <div className="flex flex-col items-center pt-2 text-center">
      <span aria-hidden="true" className="grid size-14 place-items-center rounded-full bg-marker text-marker-ink">
        {asked || problem ? <ShieldIcon size={26} /> : <span className="size-6 animate-spin rounded-full border-[2.5px] border-current border-t-transparent" />}
      </span>
      <h2 id="watch-check-title" className="title mt-5 text-[26px]">Quick security check</h2>
      <p role={problem ? 'alert' : 'status'} className="mt-2.5 max-w-[34ch] text-[16px] text-fg-2">
        {problem || (asked ? 'Confirm you’re a person to go on watching.' : 'Making sure you’re a person. It usually takes a second.')}
      </p>
      <div ref={box} className={asked ? 'mt-6 flex min-h-[65px] w-full justify-center' : 'w-full'} />
      {problem && <button type="button" onClick={retry} className={`${primaryButton} mt-6 w-full`}>Try again</button>}
      {(asked || problem) && <Link href="/" className="mt-5 text-[15px] font-semibold text-fg-2 underline underline-offset-4 hover:text-fg">Leave Videos</Link>}
    </div>
  );
}

interface WatchCheckProps {
  /** Whether the viewer may watch, apart from this check. */
  enabled: boolean;
  /** What must not play without the check. */
  guarded: RefObject<HTMLElement | null>;
}

/**
 * Keeps the watch pass going: renews it unseen while someone is watching. Once it has run out, everything in `guarded`
 * stops and a dialog runs the check, which closes by itself for most people.
 */
export default function WatchCheck({ enabled, guarded }: WatchCheckProps) {
  const end = useWatchPassEnd();
  const visible = usePageVisible();
  const held = useAdsHeld();
  const needed = enabled && !end;
  const [open, setOpen] = useState(false);
  // A sign-in or payment form that is already open gets finished first.
  if (needed && visible && !held && !open) setOpen(true);
  if (!needed && open) setOpen(false);
  useHoldAds(open);

  useEffect(() => {
    if (!needed || !guarded.current) return undefined;
    // The dialog can't show over a full-screen player.
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    return pausePlayback(guarded.current);
  }, [needed, guarded]);

  useEffect(() => {
    if (!enabled || !end) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    const renewIn = (wait: number) => { timer = setTimeout(renew, wait); };
    async function renew() {
      // Left open in the background: let it run out, and check again when they come back.
      if (document.hidden && !(guarded.current && isPlaying(guarded.current))) return renewIn(RETRY_MS);
      try {
        await requestWatchPass(await checkInCorner({ silent: true, signal }), signal);
      } catch {
        if (!signal.aborted) renewIn(RETRY_MS);
      }
    }
    const left = end - Date.now();
    renewIn(Math.max(left - RENEW_BEFORE_MS, left / 2));
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [enabled, end, guarded]);

  return (
    <Modal open={open} onClose={() => {}} dismissible={false} labelledBy="watch-check-title">
      <Check />
    </Modal>
  );
}
