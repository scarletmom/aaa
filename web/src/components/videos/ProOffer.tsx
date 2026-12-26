'use client';

import { cn } from '@/lib/cn';
import type { CatalogVideo } from '@/lib/videos';
import { useUpgrade } from '../checkout/UpgradeProvider';
import { CrownIcon, LockIcon } from '../ui/Icons';
import { proButton } from '../ui/styles';

export function ProBadge({ className, label = 'Pro' }: { className?: string; label?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-[5px] bg-marker px-1.5 py-px text-[11.5px] font-bold tracking-[0.04em] text-marker-ink uppercase', className)}>
      <CrownIcon size={11} />
      {label}
    </span>
  );
}

/** In place of the player when a Pro video has no free version: the poster, a lock and the way to Pro. */
export function LockedPlayer({ video }: { video: CatalogVideo }) {
  const upgrade = useUpgrade();
  return (
    <div className="relative grid aspect-video place-items-center overflow-hidden bg-black text-white md:rounded-3xl">
      {video.poster && (
        <img src={video.poster} alt="" aria-hidden="true" className="absolute inset-0 size-full scale-110 object-cover opacity-45 blur-2xl" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-black/30" />
      <div className="relative flex max-w-[420px] flex-col items-center px-6 text-center">
        <span className="grid size-12 place-items-center rounded-full bg-marker text-marker-ink shadow-lg shadow-black/30 max-sm:size-10">
          <LockIcon size={22} />
        </span>
        <p className="mt-3 text-[17px] leading-tight font-bold max-sm:mt-2 max-sm:text-[15px]">This video is for Pro</p>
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
          {fullDuration ? `Watch the full ${fullDuration} video with Pro.` : 'Watch the full video with Pro.'}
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
