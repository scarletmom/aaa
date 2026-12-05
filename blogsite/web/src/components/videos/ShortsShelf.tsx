'use client';

import Link from 'next/link';
import { useId } from 'react';
import { shortUrl } from '@/lib/format';
import type { CatalogVideo } from '@/lib/videos';
import { CrownIcon } from '../ui/Icons';
import { useUpgrade } from './ProOffer';
import { blockTitle } from './styles';
import { FittedThumb, videoStats } from './VideoCard';

function ShortCard({ video }: { video: CatalogVideo }) {
  const meta = videoStats(video).join(' · ');
  return (
    <Link href={shortUrl(video.id)} className="group block w-[168px] flex-none snap-start sm:w-[196px]">
      <span className="relative block aspect-[9/16] overflow-hidden rounded-xl bg-img">
        <FittedThumb src={video.thumb} />
        {video.duration && (
          <span className="absolute right-2 bottom-2 rounded-[5px] bg-black/80 px-1.5 py-px text-[12px] font-semibold text-white tabular-nums">{video.duration}</span>
        )}
      </span>
      <span className="mt-2.5 line-clamp-2 px-0.5 text-[14.5px] leading-[1.35] font-semibold decoration-1 underline-offset-[0.14em] group-hover:underline">
        {video.title}
      </span>
      {meta && <span className="mt-1 block px-0.5 text-[12.5px] text-muted">{meta}</span>}
    </Link>
  );
}

/** Closes a shelf when the other shorts are for Member Pro. */
function ProShortsCard({ lockedCount, posters }: { lockedCount: number; posters: string[] }) {
  const upgrade = useUpgrade();
  return (
    <button type="button" onClick={upgrade} className="group block w-[168px] flex-none self-start snap-start text-left sm:w-[196px]">
      <span className="relative flex aspect-[9/16] flex-col items-center justify-center overflow-hidden rounded-xl bg-[#0c0a07] px-4 text-center text-white">
        {posters[0] && <img src={posters[0]} alt="" aria-hidden="true" loading="lazy" decoding="async" className="absolute inset-0 size-full scale-125 object-cover opacity-35 blur-xl" />}
        <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-b from-amber-400/25 via-black/40 to-black/70" />
        <span className="relative grid size-12 place-items-center rounded-xl bg-amber-400 text-black shadow-lg shadow-black/40 transition-transform group-hover:scale-105">
          <CrownIcon size={22} />
        </span>
        <span className="relative mt-3 text-[15px] leading-tight font-bold">More shorts with Pro</span>
        <span className="relative mt-1 text-[12.5px] text-white/75">{lockedCount.toLocaleString('en-US')} more for Member Pro</span>
      </span>
      <span className="mt-2.5 block px-0.5 text-[14.5px] leading-[1.35] font-semibold text-amber-600 group-hover:underline dark:text-amber-400">Get Member Pro</span>
    </button>
  );
}

export default function ShortsShelf({ shorts, lockedCount = 0 }: { shorts: CatalogVideo[]; lockedCount?: number }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="pb-10">
      <h2 id={titleId} className={blockTitle}>Shorts</h2>
      <div className="no-scrollbar -mx-4 flex snap-x gap-3 overflow-x-auto px-4 scroll-px-4 sm:-mx-6 sm:gap-4 sm:px-6 sm:scroll-px-6">
        {shorts.map((video) => <ShortCard key={video.id} video={video} />)}
        {lockedCount > 0 && <ProShortsCard lockedCount={lockedCount} posters={shorts.map((video) => video.thumb).filter(Boolean)} />}
      </div>
    </section>
  );
}
