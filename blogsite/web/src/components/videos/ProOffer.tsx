'use client';

import { createContext, useContext } from 'react';
import { cn } from '@/lib/cn';
import type { CatalogVideo } from '@/lib/videos';
import { CrownIcon, LockIcon } from '../ui/Icons';

/** Opens the Member Pro plans; provided by the videos app. */
export const UpgradeContext = createContext<() => void>(() => {});
export const useUpgrade = () => useContext(UpgradeContext);

export const proButton =
  'inline-flex h-11 items-center justify-center gap-2 rounded-full bg-amber-400 px-5 text-[15px] font-semibold text-black transition-colors hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400';

export function ProBadge({ className, label = 'Pro' }: { className?: string; label?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-[5px] bg-amber-400 px-1.5 py-px text-[11.5px] font-bold tracking-[0.04em] text-black uppercase', className)}>
      <CrownIcon size={11} />
      {label}
    </span>
  );
}

/** In place of the player when a Member Pro video has no free version: the poster, a lock and the way to Pro. */
export function LockedPlayer({ video }: { video: CatalogVideo }) {
  const upgrade = useUpgrade();
  return (
    <div className="relative grid aspect-video place-items-center overflow-hidden bg-black text-white sm:rounded-2xl">
      {video.poster && (
        <img src={video.poster} alt="" aria-hidden="true" className="absolute inset-0 size-full scale-110 object-cover opacity-45 blur-2xl" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-black/30" />
      <div className="relative flex max-w-[420px] flex-col items-center px-6 text-center">
        <span className="grid size-12 place-items-center rounded-full bg-amber-400 text-black shadow-lg shadow-black/30 max-sm:size-10">
          <LockIcon size={22} />
        </span>
        <p className="mt-3 text-[17px] leading-tight font-bold max-sm:mt-2 max-sm:text-[15px]">This video is for Member Pro</p>
        <p className="mt-1 text-[14px] text-white/75 max-sm:hidden">Get Pro to watch it, and every Pro video and short, with no ads.</p>
        <button type="button" onClick={upgrade} className={cn(proButton, 'mt-4 max-sm:mt-3 max-sm:h-10 max-sm:text-[14px]')}>
          <CrownIcon size={16} />
          Get Pro to watch
        </button>
      </div>
    </div>
  );
}

/** Over the player when a free version ends: the full video is for Pro. */
export function PreviewEndCard({ fullDuration, onReplay }: { fullDuration: string | null; onReplay: () => void }) {
  const upgrade = useUpgrade();
  return (
    <div role="dialog" aria-labelledby="preview-end-title" className="absolute inset-0 grid place-items-center bg-black/85 px-6 text-center text-white backdrop-blur-sm">
      <div className="flex max-w-[440px] flex-col items-center">
        <ProBadge label="Full video" />
        <p id="preview-end-title" className="mt-3 text-[18px] leading-tight font-bold max-sm:mt-2 max-sm:text-[15.5px]">
          That was the free preview
        </p>
        <p className="mt-1 text-[14px] text-white/75 max-sm:text-[13px]">
          {fullDuration ? `Watch the full ${fullDuration} video with Member Pro.` : 'Watch the full video with Member Pro.'}
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2.5 max-sm:mt-3">
          <button type="button" onClick={upgrade} className={cn(proButton, 'max-sm:h-10 max-sm:text-[14px]')}>
            <CrownIcon size={16} />
            Get Pro
          </button>
          <button
            type="button"
            onClick={onReplay}
            className="h-11 rounded-full border border-white/35 px-5 text-[15px] font-semibold transition-colors hover:bg-white/10 max-sm:h-10 max-sm:text-[14px]"
          >
            Watch again
          </button>
        </div>
      </div>
    </div>
  );
}

/** Under the player while a free version plays in place of a Pro video. */
export function PreviewBanner({ previewDuration, fullDuration }: { previewDuration: string | null; fullDuration: string | null }) {
  const upgrade = useUpgrade();
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[14px] bg-amber-400/12 px-4 py-3 ring-1 ring-amber-400/40 max-sm:mx-0">
      <span className="grid size-9 flex-none place-items-center rounded-full bg-amber-400 text-black">
        <CrownIcon size={17} />
      </span>
      <p className="min-w-0 flex-1 text-[14px] leading-snug">
        <span className="block font-semibold">You’re watching the free {previewDuration ? `${previewDuration} ` : ''}preview</span>
        <span className="text-fg-2">The full {fullDuration ? `${fullDuration} ` : ''}video is for Member Pro, with no ads.</span>
      </p>
      <button type="button" onClick={upgrade} className={cn(proButton, 'h-10 text-[14px] max-sm:w-full')}>
        Watch full video
      </button>
    </div>
  );
}
