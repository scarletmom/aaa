'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { useHoldAds } from '@/lib/ads';
import { cn } from '@/lib/cn';
import { profileUrl } from '@/lib/format';
import { saveSession, useSession } from '@/lib/session';
import { menuClass, MoreRows } from '../profile/MenuRows';
import AuthPanel from './AuthPanel';

/** Only a path on this site: anything else could send a visitor who just signed in somewhere they didn't expect. */
function nextPath(value: string | null): string {
  try {
    const url = new URL(value || profileUrl, window.location.origin);
    return url.origin === window.location.origin ? url.pathname + url.search + url.hash : profileUrl;
  } catch {
    return profileUrl;
  }
}

/** Sign-in as a page, for sections that need an account. Ads stay off here, as in the sign-in dialog. */
export default function SignInPage() {
  const router = useRouter();
  const session = useSession();
  const next = useSearchParams().get('next');
  useHoldAds(true);

  // Also covers opening this page while already signed in, or signing in from another tab.
  useEffect(() => {
    if (session) router.replace(nextPath(next));
  }, [session, next, router]);

  return (
    <section aria-labelledby="auth-title" className="page grid min-h-[calc(100svh-var(--header-h)-var(--tab-bar-h)-var(--tab-bump))] content-center justify-items-center gap-4 py-6 md:min-h-svh">
      <div className="w-full max-w-[440px] rounded-3xl bg-surface px-5 pt-8 pb-7 sm:px-8">
        <AuthPanel onSignedIn={saveSession} onKeyShown={() => {}} />
      </div>
      {/* A guest who taps Profile on a phone lands here, so its menu is here too. */}
      {(!next || next === profileUrl) && <div className={cn(menuClass, 'w-full max-w-[440px] md:hidden')}><MoreRows /></div>}
    </section>
  );
}
