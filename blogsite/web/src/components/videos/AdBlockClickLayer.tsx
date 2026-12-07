'use client';

import { useEffect, useState } from 'react';
import { useAdsHeld } from '@/lib/ads';

const DIRECT_LINK = 'https://uplcm.com/4/12297368';
const REARM_MS = 10_000;

/**
 * For viewers blocking ads: an invisible layer over the app whose first tap opens the direct link, then lifts so the
 * app works until it returns 10 seconds later. Dialogs open in the top layer, above it.
 */
export default function AdBlockClickLayer({ active }: { active: boolean }) {
  const held = useAdsHeld();
  const [armed, setArmed] = useState(true);

  useEffect(() => {
    if (armed) return;
    const timer = setTimeout(() => setArmed(true), REARM_MS);
    return () => clearTimeout(timer);
  }, [armed]);

  if (!active || held || !armed) return null;

  const openDirectLink = () => {
    const tab = window.open(DIRECT_LINK, '_blank');
    if (tab) tab.opener = null;
    setArmed(false);
  };

  return <div aria-hidden="true" onClick={openDirectLink} className="fixed inset-0 z-40 cursor-pointer" />;
}
