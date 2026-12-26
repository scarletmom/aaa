'use client';

import Link from 'next/link';
import { useRef } from 'react';
import { cn } from '@/lib/cn';
import { channelsTabUrl } from '@/lib/format';
import type { VideoPage } from '@/lib/videos';
import { quietButton } from '../ui/styles';
import { videoCount } from './ChannelsView';
import Pager from './Pager';
import { videoGrid } from './styles';
import VideoCard, { ChannelAvatar } from './VideoCard';

interface CategoryViewProps {
  slug: string;
  /** A page of this category's videos; its `channels` list names the category. */
  page: VideoPage;
  onPage: (page: number) => void;
  busy: boolean;
}

/** Every video in one category, a page at a time. */
export default function CategoryView({ slug, page, onPage, busy }: CategoryViewProps) {
  const topRef = useRef<HTMLDivElement>(null);
  const category = page.channels.find((channel) => channel.slug === slug);

  if (!category) {
    return (
      <div className="flex flex-col items-center gap-4 py-24 text-center">
        <p className="text-muted">This category doesn’t exist or has no videos yet.</p>
        <Link href={channelsTabUrl} className={quietButton}>
          All categories
        </Link>
      </div>
    );
  }

  return (
    <div ref={topRef} className="scroll-mt-4 pt-2 pb-2">
      <header className="mb-6 flex items-center gap-4">
        <ChannelAvatar name={category.name} src={category.avatar || undefined} className="size-16 text-[18px] sm:size-20 sm:text-[22px]" />
        <div className="min-w-0">
          <h1 className="truncate title text-[24px] md:text-[32px]">{category.name}</h1>
          <p className="mt-1 text-[13.5px] text-muted">{videoCount(category.count)}</p>
        </div>
      </header>
      <div aria-busy={busy} className={cn(videoGrid, 'pb-8 transition-opacity', busy && 'opacity-60')}>
        {page.videos.map((video) => <VideoCard key={video.id} video={video} />)}
      </div>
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
