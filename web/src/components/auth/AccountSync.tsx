'use client';

import { useEffect, useState } from 'react';
import { passEndsAt } from '@/lib/adFree';
import { claimSearches, watchForSignOut } from '@/lib/keptSearch';
import { onSignedOutElsewhere, renewSession } from '@/lib/renewSession';
import { useSession } from '@/lib/session';
import AuthDialog from './AuthDialog';

const RENEW_BEFORE_MS = 30 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;

/** Re-checks the session with the server once per full page load, and again before its ad-free pass runs out. */
export default function AccountSync() {
  // Why this device was just signed out, when the server says (another device took its place).
  const [signedOutNotice, setSignedOutNotice] = useState('');
  const session = useSession();
  const pass = session?.adFree ?? null;
  const accountId = session?.id ?? '';

  useEffect(() => {
    const stop = onSignedOutElsewhere(setSignedOutNotice);
    renewSession();
    return stop;
  }, []);

  useEffect(watchForSignOut, []);
  useEffect(() => { if (accountId) claimSearches(accountId); }, [accountId]);

  useEffect(() => {
    const endsAt = passEndsAt(pass);
    if (!endsAt) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const plan = () => {
      if (!stopped) timer = setTimeout(() => renewSession().then(plan), Math.max(endsAt - Date.now() - RENEW_BEFORE_MS, RETRY_MS));
    };
    plan();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [pass]);

  if (!signedOutNotice) return null;
  return <AuthDialog open onClose={() => setSignedOutNotice('')} initialMode="signIn" notice={signedOutNotice} />;
}
