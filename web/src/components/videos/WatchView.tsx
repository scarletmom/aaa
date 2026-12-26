'use client';

import Link from 'next/link';
import { type MouseEvent, type ReactNode, useState } from 'react';
import { episodeLabel, episodeName, pushEpisodeUrl, titleWithEpisode } from '@/lib/episodes';
import { cn } from '@/lib/cn';
import { categoryUrl, videoUrl } from '@/lib/format';
import type { CatalogVideo, Episode, VideoAccess } from '@/lib/videos';
import { ChevronIcon, CrownIcon } from '../ui/Icons';
import CommentsSection from './CommentsSection';
import { blockTitle, watchTitle } from './styles';
import EmbeddedPlayer from './EmbeddedPlayer';
import { useUpgrade } from '../checkout/UpgradeProvider';
import { proButton } from '../ui/styles';
import { LockedPlayer, PreviewEndCard, ProBadge } from './ProOffer';
import ShareVideoButton from './ShareVideoButton';
import VideoCard, { ChannelAvatar, Thumb, videoStats } from './VideoCard';

interface WatchViewProps {
  video: CatalogVideo;
  /** The API's signed play endpoint for this video (its free version's, when locked), or '' when there's nothing to play. */
  playEndpoint: string;
  access: VideoAccess;
  /** The Pro video this one is a shorter cut of. */
  fullVersion: CatalogVideo | null;
  /** Recommendations for this video, shown beside it on wide screens. */
  upNext: CatalogVideo[];
  /** The home page's catalogue, browsed below. */
  moreVideos: ReactNode;
  channelPoster?: string;
  /** The playing episode (0-based), or -1. */
  episode: number;
  /** `?ep=` as given (from 1), or 0; the player picks the file from it. */
  requestedEpisode: number;
  start: number;
  onEpisodes: (episodes: Episode[], playing: number) => void;
}

const channelPillClass = 'inline-flex min-w-0 items-center gap-2 rounded-full bg-surface py-1 pr-3.5 pl-1';

export default function WatchView({ video, playEndpoint, access, fullVersion, upNext, moreVideos, channelPoster, episode, requestedEpisode, start, onEpisodes }: WatchViewProps) {
  // Keyed by video so the description starts hidden again on the next video.
  const [detailsFor, setDetailsFor] = useState<string | null>(null);
  const previewing = access.locked && Boolean(playEndpoint);
  const [endedFor, setEndedFor] = useState<string | null>(null);
  const [replays, setReplays] = useState(0);
  const previewEnded = previewing && endedFor === video.id;

  const endPreview = () => {
    // The end card is on this page, which can't be seen over a fullscreen player.
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    setEndedFor(video.id);
  };
  const detailsOpen = detailsFor === video.id;
  const title = titleWithEpisode(video, episode);
  const hasDetails = Boolean(video.description || video.tags.length);

  return (
    <WatchLayout upNext={upNext.length > 0 && upNext.map((item) => <VideoCard key={item.id} video={item} compact />)} moreVideos={moreVideos}>
      <article className="min-w-0">
        <div className="-mx-4 md:mx-0">
          {access.locked && !playEndpoint ? (
            <LockedPlayer video={video} />
          ) : (
            <EmbeddedPlayer
              key={`${video.id}:${replays}`}
              videoId={video.id}
              endpoint={playEndpoint}
              title={title}
              episode={requestedEpisode}
              start={previewing ? 0 : start}
              onEpisodes={onEpisodes}
              onEnded={previewing ? endPreview : undefined}
              overlay={previewEnded && (
                <PreviewEndCard
                  fullDuration={video.duration}
                  onReplay={() => {
                    setEndedFor(null);
                    setReplays((count) => count + 1);
                  }}
                />
              )}
            />
          )}
        </div>

        {previewing && <PreviewBanner video={video} />}
        {fullVersion && <FullVersionNote video={fullVersion} />}

        <h1 title={title} className={watchTitle}>{title}</h1>
        <div className="mt-1 flex items-center gap-3">
          <p className="flex min-w-0 flex-1 flex-wrap items-center text-[13px] text-muted [&>span+span]:before:mx-1.5 [&>span+span]:before:content-['·']">
            {video.pro && <ProBadge className="mr-2" />}
            {video.live && <span className="font-semibold text-danger">Live</span>}
            {videoStats(video, { full: true }).map((part) => <span key={part}>{part}</span>)}
          </p>
          {hasDetails && (
            <button
              type="button"
              onClick={() => setDetailsFor(detailsOpen ? null : video.id)}
              aria-expanded={detailsOpen}
              aria-controls="video-description"
              className="flex flex-none items-center gap-0.5 rounded-full py-1 pr-1.5 pl-2.5 text-[13px] font-semibold transition-colors hover:bg-surface-2"
            >
              Description
              <ChevronIcon size={16} className={cn('transition-transform', detailsOpen ? '-rotate-90' : 'rotate-90')} />
            </button>
          )}
        </div>

        {detailsOpen && (
          <div id="video-description" className="mt-3 rounded-[14px] bg-surface px-4 py-3.5">
            {video.description && (
              <p className="text-[15.5px] leading-[1.6] [overflow-wrap:anywhere] whitespace-pre-line text-fg-2">{video.description}</p>
            )}
            {video.tags.length > 0 && <p className={cn('text-[13px] text-muted', video.description && 'mt-2.5')}>{video.tags.join(', ')}</p>}
          </div>
        )}

        {(video.channel || video.shareCode) && (
          <div className="mt-3 flex items-center gap-3">
            {video.channel && (video.channelSlug ? (
              <Link href={categoryUrl(video.channelSlug)} className={cn(channelPillClass, 'transition-colors hover:bg-surface-2')}>
                <ChannelAvatar name={video.channel} src={channelPoster} className="size-8 text-[11px]" />
                <span className="truncate text-[14px] font-bold">{video.channel}</span>
              </Link>
            ) : (
              <p className={channelPillClass}>
                <ChannelAvatar name={video.channel} src={channelPoster} className="size-8 text-[11px]" />
                <span className="truncate text-[14px] font-bold">{video.channel}</span>
              </p>
            ))}
            {video.shareCode && <ShareVideoButton key={video.id} code={video.shareCode} className="ml-auto" />}
          </div>
        )}

        {video.episodes.length > 0 && <EpisodeList video={video} current={episode} />}

        <CommentsSection key={video.id} videoId={video.id} />
      </article>
    </WatchLayout>
  );
}

/** Under the player while a free version plays in place of a Pro video. */
function PreviewBanner({ video }: { video: CatalogVideo }) {
  const upgrade = useUpgrade();
  return (
    <div className="mt-3 flex items-center gap-3 rounded-[14px] bg-surface p-2.5 max-sm:flex-wrap sm:pr-4">
      <Thumb video={video} className="w-[132px] flex-none rounded-[10px] max-sm:w-[112px]" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[12px] font-bold tracking-[0.06em] text-muted">Full video available</span>
        <span className="line-clamp-2 text-[14.5px] leading-[1.35] font-semibold">{video.title}</span>
      </span>
      <button type="button" onClick={upgrade} className={cn(proButton, 'h-10 flex-none text-[14px] max-sm:w-full')}>
        <CrownIcon size={16} />
        Watch full video
      </button>
    </div>
  );
}

/** Watching a shorter cut directly: the full video is a tap away. */
function FullVersionNote({ video }: { video: CatalogVideo }) {
  return (
    <Link
      href={videoUrl(video.id)}
      className="group mt-3 flex items-center gap-3 rounded-[14px] bg-surface p-2.5 pr-4 transition-colors hover:bg-surface-2"
    >
      <Thumb video={video} className="w-[132px] flex-none rounded-[10px] max-sm:w-[112px]" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[12px] font-bold tracking-[0.06em] text-muted">This is a shorter cut</span>
        <span className="line-clamp-2 text-[14.5px] leading-[1.35] font-semibold group-hover:underline">Watch the full video{video.duration ? ` (${video.duration})` : ''}</span>
        <span className="truncate text-[13px] text-muted">{video.title}</span>
      </span>
    </Link>
  );
}

/** The page around a playing video: Up next beside it on wide screens (below on phones), then the catalogue. */
export function WatchLayout({ children, upNext, moreVideos }: { children: ReactNode; upNext: ReactNode; moreVideos: ReactNode }) {
  return (
    <div className="grid gap-6 pb-14 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-10">
      {children}

      {upNext && (
        <aside aria-labelledby="up-next-title">
          <h2 id="up-next-title" className={blockTitle}>Up next</h2>
          <div className="grid gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-1 lg:gap-3">{upNext}</div>
        </aside>
      )}

      {moreVideos && (
        <section aria-labelledby="more-videos-title" className="min-w-0 lg:col-span-2">
          <h2 id="more-videos-title" className={blockTitle}>More videos</h2>
          {moreVideos}
        </section>
      )}
    </div>
  );
}

function EpisodeList({ video, current }: { video: CatalogVideo; current: number }) {
  // The address (and so `current`) updates in a transition; light up the pick at once so the click never looks lost.
  const [pick, setPick] = useState<{ index: number; from: number } | null>(null);
  if (pick && pick.from !== current) setPick(null);
  const shown = pick && pick.from === current ? pick.index : current;

  const open = (event: MouseEvent, index: number) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (index === shown) return;
    setPick({ index, from: current });
    pushEpisodeUrl(video.id, index + 1);
  };

  return (
    <section aria-labelledby="episodes-title" className="mt-4">
      <h2 id="episodes-title" className="mb-2 text-[12px] font-bold tracking-[0.06em] text-muted uppercase">Episodes</h2>
      <ol className="flex max-h-[200px] flex-wrap gap-2 overflow-y-auto">
        {video.episodes.map((_, index) => (
          <li key={index} className="max-w-full">
            <a
              href={videoUrl(video.id, index + 1)}
              onClick={(event) => open(event, index)}
              title={episodeName(video, index)}
              aria-current={index === shown ? 'page' : undefined}
              className="block max-w-full min-w-12 truncate rounded-md border border-line bg-surface px-3 py-1.5 text-center text-[14px] font-semibold tabular-nums transition-colors hover:border-fg aria-[current=page]:border-fg aria-[current=page]:bg-danger aria-[current=page]:text-white"
            >
              {episodeLabel(video, index)}
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}
