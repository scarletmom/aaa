'use client';

import { usePathname } from 'next/navigation';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { type AdBlockResult, detectAdBlock, isCrawler } from '@/lib/adBlock';
import { useAdFree } from '@/lib/adFree';
import { useAdsHeld } from '@/lib/ads';
import { privacyUrl, profileUrl, signInPageUrl, videosUrl } from '@/lib/format';
import { useHydrated, useSession } from '@/lib/session';
import AdBlockDialog from './AdBlockDialog';
import ViewerAds from './ViewerAds';

const ClearedContext = createContext(false);

/** Whether the viewer may go on: ads aren't blocked, or they have an ad-free pass. False until that's known. */
export const useAdsCleared = () => useContext(ClearedContext);

/**
 * Around every page: loads the ads, and shows a notice in place of the page while an ad blocker is on. Someone with an
 * ad-free pass (Pro) gets neither, and neither does the sign-in page, which Pro members need to get theirs. The privacy
 * page never gets the notice: anyone must be able to ask for a removal.
 */
export default function AdGate({ children }: { children: ReactNode }) {
  const hydrated = useHydrated();
  const session = useSession();
  const pass = useAdFree(session);
  const adFree = hydrated ? pass : null;
  const withAds = adFree === false;
  const pathname = usePathname();
  const signingIn = pathname === signInPageUrl;
  const alwaysOpen = signingIn || pathname === privacyUrl;
  // These send a guest straight to the sign-in page, where a tag that had already started would still be running.
  const leaving = !session && (pathname === videosUrl || pathname === profileUrl);
  const held = useAdsHeld();
  const [found, setFound] = useState<AdBlockResult | null>(null);
  const [stopped, setStopped] = useState(false);

  useEffect(() => {
    if (!withAds || isCrawler()) return undefined;
    let cancelled = false;
    detectAdBlock().then((result) => { if (!cancelled) setFound(result); });
    return () => { cancelled = true; };
  }, [withAds]);

  // A sign-in or payment form that is already open gets finished first; one opened from the notice leaves it up.
  if (withAds && found?.blocked && !held && !alwaysOpen && !stopped) setStopped(true);
  const walled = stopped && withAds && !alwaysOpen;

  return (
    <ClearedContext.Provider value={adFree === true || (withAds && found?.blocked === false)}>
      <ViewerAds adFree={adFree} quiet={signingIn || leaving} />
      {walled ? null : children}
      <AdBlockDialog open={walled} brave={Boolean(found?.brave)} guest={!session} />
    </ClearedContext.Provider>
  );
}
