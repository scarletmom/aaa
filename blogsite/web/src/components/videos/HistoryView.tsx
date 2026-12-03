'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { timeAgo, videoUrl, videosUrl } from '@/lib/format';
import type { HistoryItem, HistoryKind, HistoryPage, TeraboxListing } from '@/lib/videos';
import { CloseIcon } from '../ui/Icons';
import Pager from './Pager';
import { FittedThumb } from './VideoCard';

interface HistoryViewProps {
  page: HistoryPage;
  onPage: (page: number) => void;
  busy: boolean;
  onRemove: (kind: HistoryKind, key: string) => Promise<void>;
  onClear: () => Promise<void>;
  onPlayTerabox: (video: TeraboxListing) => void;
}

const dayFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'long' });
const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const DAY_MS = 24 * 60 * 60 * 1000;

function dayLabel(iso: string): string {
  const date = new Date(iso);
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  const startOfDay = new Date(date).setHours(0, 0, 0, 0);
  const daysAgo = Math.round((startOfToday - startOfDay) / DAY_MS);
  if (daysAgo <= 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  if (daysAgo < 7) return dayFormat.format(date);
  return dateFormat.format(date);
}

function groupByDay(items: HistoryItem[]) {
  const groups: { label: string; items: HistoryItem[] }[] = [];
  for (const item of items) {
    const label = dayLabel(item.watchedAt);
    if (groups.at(-1)?.label !== label) groups.push({ label, items: [] });
    groups.at(-1)!.items.push(item);
  }
  return groups;
}

const itemId = (item: { kind: HistoryKind; key: string }) => `${item.kind}:${item.key}`;

function HistoryRow({ item, onPlayTerabox, onRemove }: { item: HistoryItem; onPlayTerabox: () => void; onRemove: () => void }) {
  const title = item.video?.title ?? item.terabox?.title ?? '';
  const poster = item.video?.thumb ?? (item.terabox?.thumbnailSmall || item.terabox?.thumbnail) ?? '';
  const duration = item.video?.duration ?? item.terabox?.duration ?? '';
  const source = item.kind === 'terabox' ? 'Terabox' : item.video?.channel;
  const watched = [item.count > 1 ? `Watched ${item.count} times` : 'Watched', timeAgo(item.watchedAt)].join(' · ');

  const body = (
    <>
      <span className="relative block aspect-video w-[150px] flex-none overflow-hidden rounded-[10px] bg-img sm:w-[220px]">
        <FittedThumb src={poster} />
        {duration && (
          <span className="absolute right-1.5 bottom-1.5 rounded-[5px] bg-black/80 px-1.5 py-px text-[12px] font-semibold text-white tabular-nums">{duration}</span>
        )}
      </span>
      <span className="flex min-w-0 flex-col gap-1 pt-0.5">
        <span className="line-clamp-2 text-[14.5px] leading-[1.35] font-semibold decoration-1 underline-offset-[0.14em] group-hover:underline sm:text-[16px]">
          {title}
        </span>
        {source && <span className="truncate text-[13px] text-fg-2">{source}</span>}
        <span className="text-[12.5px] text-muted">{watched}</span>
      </span>
    </>
  );

  return (
    <li className="flex items-start gap-2">
      {item.kind === 'video' ? (
        <Link href={videoUrl(item.key)} className="group flex min-w-0 flex-1 gap-3 text-left">{body}</Link>
      ) : (
        <button type="button" onClick={onPlayTerabox} className="group flex min-w-0 flex-1 gap-3 text-left">{body}</button>
      )}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove “${title}” from history`}
        title="Remove from history"
        className="grid size-9 flex-none place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-fg"
      >
        <CloseIcon size={16} />
      </button>
    </li>
  );
}

/** The videos and Terabox videos this account has watched, newest first, grouped by day. */
export default function HistoryView({ page, onPage, busy, onRemove, onClear, onPlayTerabox }: HistoryViewProps) {
  const topRef = useRef<HTMLDivElement>(null);
  const [removed, setRemoved] = useState<Set<string>>(() => new Set());
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState('');
  const items = page.items.filter((item) => !removed.has(itemId(item)));

  const remove = async (item: HistoryItem) => {
    setProblem('');
    setRemoved((now) => new Set(now).add(itemId(item)));
    try {
      await onRemove(item.kind, item.key);
    } catch (err) {
      setRemoved((now) => {
        const next = new Set(now);
        next.delete(itemId(item));
        return next;
      });
      setProblem(err instanceof Error ? err.message : 'Couldn’t remove that video. Please try again.');
    }
  };

  const clear = async () => {
    setProblem('');
    setConfirming(false);
    try {
      await onClear();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'Couldn’t clear your history. Please try again.');
    }
  };

  return (
    <div ref={topRef} className="mx-auto max-w-[860px] scroll-mt-16 pt-5 pb-2">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[24px] leading-[1.15] font-bold md:text-[32px]">History</h1>
          <p className="mt-1 text-[13.5px] text-muted">Videos you’ve watched, newest first. Only you can see this.</p>
        </div>
        {page.total > 0 && (confirming ? (
          <div className="flex items-center gap-2">
            <span className="text-[13.5px] text-fg-2">Clear all watch history?</span>
            <button type="button" onClick={clear} className="h-9 rounded-full bg-fg px-4 text-[13.5px] font-semibold text-bg">Clear</button>
            <button type="button" onClick={() => setConfirming(false)} className="h-9 rounded-full border border-line px-4 text-[13.5px] font-semibold hover:border-fg">
              Cancel
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className="h-9 rounded-full border border-line px-4 text-[13.5px] font-semibold hover:border-fg">
            Clear all history
          </button>
        ))}
      </header>

      {problem && <p role="alert" className="mb-4 text-[13.5px] text-accent">{problem}</p>}

      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-4 py-20 text-center">
          <p className="text-muted">Videos you watch will show up here.</p>
          <Link href={videosUrl} className="flex h-10 items-center rounded-full border border-line px-5 text-[14px] font-semibold hover:border-fg">
            Browse videos
          </Link>
        </div>
      ) : (
        <div aria-busy={busy} className={cn('flex flex-col gap-7 pb-8 transition-opacity', busy && 'opacity-60')}>
          {groupByDay(items).map((group) => (
            <section key={group.label} aria-label={group.label}>
              <h2 className="mb-3 text-[15px] font-bold">{group.label}</h2>
              <ul className="flex flex-col gap-3.5">
                {group.items.map((item) => (
                  <HistoryRow
                    key={itemId(item)}
                    item={item}
                    onPlayTerabox={() => item.terabox && onPlayTerabox(item.terabox)}
                    onRemove={() => remove(item)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <Pager
        page={page.page}
        pages={page.pages}
        busy={busy}
        onPage={(next) => {
          onPage(next);
          topRef.current?.scrollIntoView({ block: 'start' });
        }}
      />
    </div>
  );
}
