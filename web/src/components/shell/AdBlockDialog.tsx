'use client';

import { useRouter } from 'next/navigation';
import { cn } from '@/lib/cn';
import { signInUrl } from '@/lib/format';
import { useProPlans } from '@/lib/pro';
import { site } from '@/lib/site';
import type { ProPlan } from '@/lib/subscription';
import { useUpgrade } from '../checkout/UpgradeProvider';
import { WarningIcon } from '../ui/Icons';
import Modal from '../ui/Modal';
import { largeQuietButton, primaryButton } from '../ui/styles';

const amount = (price: string) => Number(price.replace(/[^0-9.]/g, '')) || Infinity;
const cheapestPrice = (plans: ProPlan[]) =>
  plans.reduce<string>((best, plan) => (amount(plan.price) < amount(best) ? plan.price : best), plans[0]?.price ?? '');

interface NoticeProps {
  brave: boolean;
  /** Not signed in, so they may have Pro already. */
  guest: boolean;
}

function AdBlockNotice({ brave, guest }: NoticeProps) {
  const router = useRouter();
  const upgrade = useUpgrade();
  const { plans } = useProPlans();
  const cheapest = plans ? cheapestPrice(plans) : '';

  return (
    <>
      <span aria-hidden="true" className="grid size-14 place-items-center rounded-full bg-marker text-marker-ink">
        <WarningIcon />
      </span>
      <h2 id="adblock-title" className="title mt-5 text-[27px]">
        Ad blocker detected
      </h2>
      <p className="mt-2 text-[15.5px] leading-relaxed text-fg-2">
        Ads keep {site.name} free. {brave
          ? 'Click the lion icon, turn Shields off, then reload.'
          : 'Turn off your ad blocker here, or any VPN or DNS app that blocks ads, then reload.'}
      </p>

      <div className="mt-6 grid gap-2.5">
        <button type="button" onClick={upgrade} className={cn(primaryButton, 'w-full')}>
          {cheapest ? `Go ad-free from ${cheapest}` : 'Go ad-free'}
        </button>
        <button type="button" onClick={() => window.location.reload()} className={cn(largeQuietButton, 'w-full')}>
          Reload
        </button>
      </div>
      {guest && (
        <p className="mt-4 text-center text-[15px] text-fg-2">
          Already Pro?{' '}
          <button
            type="button"
            onClick={() => router.push(signInUrl(window.location.pathname + window.location.search))}
            className="font-semibold text-fg underline underline-offset-4"
          >
            Sign in
          </button>
        </p>
      )}
    </>
  );
}

/** Stands in the page's place until ads are allowed or the viewer goes Pro; the Pro plans open on top of it. */
export default function AdBlockDialog({ open, ...notice }: NoticeProps & { open: boolean }) {
  return (
    <Modal open={open} onClose={() => {}} dismissible={false} labelledBy="adblock-title">
      <AdBlockNotice {...notice} />
    </Modal>
  );
}
