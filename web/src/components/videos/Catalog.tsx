'use client';

import Link from 'next/link';
import { useRef, useSyncExternalStore } from 'react';
import { cn } from '@/lib/cn';
import { channelsTabUrl } from '@/lib/format';
import type { CatalogVideo, Channel, VideoPage } from '@/lib/videos';
import { ChevronIcon } from '../ui/Icons';
import { chip as chipClass } from '../ui/styles';
import Pager from './Pager';
import ShortsShelf from './ShortsShelf';
import { videoGrid } from './styles';
import VideoCard, { ChannelAvatar } from './VideoCard';

interface CatalogProps {
  /** The page the server sent; it does the searching and channel filtering. */
  page: VideoPage;
  /** Shorts to break the grid up with; pages take turns showing them. */
  shorts?: CatalogVideo[];
  channel: string;
  onChannel: (channel: string) => void;
  onPage: (page: number) => void;
  /** Search words or a channel are applied. */
  filtered: boolean;
  /** Another page is loading; this one stays up meanwhile. */
  busy?: boolean;
}

// The chip row shows this many categories; the rest are on the Categories tab.
const CHANNEL_LIMIT = 10;

// The catalog repeats: this many rows of long videos, then one row of shorts.
const ROWS_BETWEEN_SHELVES = 2;
const SHORTS_PER_SHELF = 6;

// Must match videoGrid's breakpoints in styles.ts (sm 640px, lg 1080px, 2xl 1536px in globals.css).
const COLUMNS: [string, number][] = [['(min-width: 96rem)', 4], ['(min-width: 67.5rem)', 3], ['(min-width: 40rem)', 2]];

function subscribeToColumns(onChange: () => void) {
  const lists = COLUMNS.map(([query]) => window.matchMedia(query));
  lists.forEach((list) => list.addEventListener('change', onChange));
  return () => lists.forEach((list) => list.removeEventListener('change', onChange));
}
const currentColumns = () => COLUMNS.find(([query]) => window.matchMedia(query).matches)?.[1] ?? 1;

type Section = { kind: 'videos' | 'shorts'; items: CatalogVideo[] };

function interleave(regular: CatalogVideo[], shorts: CatalogVideo[], videosPerBlock: number): Section[] {
  const sections: Section[] = [];
  let videoAt = 0;
  let shortAt = 0;
  while (videoAt < regular.length || shortAt < shorts.length) {
    // With no shorts left to break them up, the remaining long videos form one grid.
    const videos = regular.slice(videoAt, shortAt < shorts.length ? videoAt + videosPerBlock : regular.length);
    videoAt += videos.length;
    if (videos.length) sections.push({ kind: 'videos', items: videos });
    // Once the long videos run out, the remaining shorts share one last shelf.
    const shelfSize = videoAt < regular.length ? SHORTS_PER_SHELF : shorts.length;
    const shelf = shorts.slice(shortAt, shortAt + shelfSize);
    shortAt += shelf.length;
    if (shelf.length) sections.push({ kind: 'shorts', items: shelf });
  }
  return sections;
}

/** One shelf per block of rows, carrying on through the shorts from where the previous page stopped. */
function shortsForPage(shorts: CatalogVideo[], page: number, shelves: number) {
  if (!shorts.length) return [];
  const count = Math.min(shelves * SHORTS_PER_SHELF, shorts.length);
  const start = ((page - 1) * shelves * SHORTS_PER_SHELF) % shorts.length;
  return Array.from({ length: count }, (_, i) => shorts[(start + i) % shorts.length]);
}

/** The first few channels, with the chosen one kept in view even when it's further down the list. */
function leadingChannels(channels: Channel[], chosen: string) {
  const first = channels.slice(0, CHANNEL_LIMIT);
  const picked = chosen && !first.some((c) => c.name === chosen) ? channels.find((c) => c.name === chosen) : undefined;
  return picked ? [picked, ...first.slice(0, CHANNEL_LIMIT - 1)] : first;
}

export default function Catalog({ page, shorts = [], channel, onChannel, onPage, filtered, busy = false }: CatalogProps) {
  const topRef = useRef<HTMLDivElement>(null);
  const leading = leadingChannels(page.channels, channel);
  const videosPerBlock = useSyncExternalStore(subscribeToColumns, currentColumns, () => 1) * ROWS_BETWEEN_SHELVES;
  const shelves = Math.max(1, Math.ceil(page.videos.length / videosPerBlock));
  const sections = interleave(page.videos, shortsForPage(shorts, page.page, shelves), videosPerBlock);

  const turnTo = (next: number) => {
    onPage(next);
    topRef.current?.scrollIntoView({ block: 'start' });
  };

  const chip = (value: string, label: string, avatar?: string) => (
    <button key={value || 'all'} type="button" aria-pressed={channel === value} onClick={() => onChannel(value)} className={cn(chipClass, value && 'pl-1.5')}>
      {value && <ChannelAvatar name={value} src={avatar || undefined} className="size-7 text-[10px]" />}
      {label}
    </button>
  );

  return (
    <div ref={topRef} className="scroll-mt-4">
      {page.channels.length > 0 && (
        <div role="group" aria-label="Categories" className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0">
          {chip('', 'All')}
          {leading.map((c) => chip(c.name, c.name, c.avatar))}
          {page.channels.length > CHANNEL_LIMIT && <Link href={channelsTabUrl} className={cn(chipClass, 'pr-2.5')}>All categories<ChevronIcon size={17} /></Link>}
        </div>
      )}
      {page.total === 0 && !shorts.length && (
        <p className="py-[72px] text-center text-[16px] text-muted">{filtered ? 'No videos match your search.' : 'New videos are on the way. Check back soon.'}</p>
      )}
      <div aria-busy={busy} className={cn('pb-4 transition-opacity', busy && 'opacity-60')}>
        {sections.map((section) => (section.kind === 'shorts' ? (
          <ShortsShelf key={`shorts-${section.items[0].id}`} shorts={section.items} />
        ) : (
          <section key={`videos-${section.items[0].id}`} aria-label="Videos" className={cn(videoGrid, 'pb-9')}>
            {section.items.map((video) => <VideoCard key={video.id} video={video} />)}
          </section>
        )))}
      </div>
      <Pager page={page.page} pages={page.pages} onPage={turnTo} busy={busy} />
    </div>
  );
}
