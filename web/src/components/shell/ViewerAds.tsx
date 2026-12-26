'use client';

import { useEffect, useState } from 'react';
import { adReloadHeld, adsHeld, guardAdTag, removeAdPushWorker, useAdsHeld } from '@/lib/ads';
import AdTag from './AdTag';

interface ViewerAdsProps {
  /** Null until it's known. */
  adFree: boolean | null;
  /** True where the tag must not start. */
  quiet: boolean;
}

/**
 * Monetag's tag for everyone without a valid ad-free pass (Pro). Rendered only after hydration: in the static
 * HTML it would run before the page knows who's signed in. It also waits while a sign-in form is open. A tag that
 * already ran can't be switched off, so turning Pro reloads.
 */
export default function ViewerAds({ adFree, quiet }: ViewerAdsProps) {
  const withAds = adFree === false;
  const held = useAdsHeld();
  const [tagLoaded, setTagLoaded] = useState(false);

  useEffect(() => {
    if (adFree === null) return;
    if (withAds) {
      // Read live: a form opened in this same commit holds ads before this effect runs.
      if (!quiet && !adsHeld()) {
        guardAdTag();
        setTagLoaded(true);
      }
      return;
    }
    removeAdPushWorker().catch(() => {});
    if (tagLoaded && !adReloadHeld()) window.location.reload();
  }, [adFree, withAds, quiet, held, tagLoaded]);

  return tagLoaded && withAds ? <AdTag /> : null;
}
