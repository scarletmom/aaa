'use client';

import { useState } from 'react';
import { cn } from '@/lib/cn';
import { useSearchUsage } from '@/lib/searchUsage';
import { useSession } from '@/lib/session';
import AuthDialog from '../auth/AuthDialog';
import { useUpgrade } from '../checkout/UpgradeProvider';
import { card, largeQuietButton, primaryButton } from '../ui/styles';
import { resetTime } from './UsageNote';

/** In place of the search box once the day's free searches are used. */
export default function LimitCard({ onSignedIn }: { onSignedIn: () => void }) {
  const upgrade = useUpgrade();
  const session = useSession();
  const usage = useSearchUsage();
  const [signIn, setSignIn] = useState(false);
  return (
    <section aria-labelledby="limit-title" className={cn(card, 'p-6 sm:p-8')}>
      <h2 id="limit-title" className="title text-[24px] sm:text-[28px]">That’s today’s {usage?.limit ?? 5} free searches</h2>
      <p className="mt-2.5 max-w-[46ch] text-[16px] text-fg-2">
        You get {usage?.limit ?? 5} more at {resetTime(usage?.resetsAt ?? null)}. Pro has no limit.
      </p>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <button type="button" onClick={upgrade} className={primaryButton}>Get Pro</button>
        {!session && <button type="button" onClick={() => setSignIn(true)} className={largeQuietButton}>Sign in</button>}
      </div>
      <AuthDialog open={signIn} onClose={() => setSignIn(false)} onSignedIn={onSignedIn} />
    </section>
  );
}
