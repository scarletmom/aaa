'use client';

import { type ReactNode, useEffect, useState } from 'react';
import { holdAdReload } from '@/lib/ads';
import { refreshAccount } from '@/lib/auth';
import { confirmProPayment } from '@/lib/pro';
import { getSession, saveSession } from '@/lib/session';
import { CheckIcon, WarningIcon } from '../ui/Icons';
import { primaryButton } from '../ui/styles';

const POLL_MS = 2500;
const GIVE_UP_MS = 90 * 1000;
// A checkout with no payment after this long was left without paying.
const UNPAID_AFTER_MS = 8 * 1000;

export type PaymentPhase = 'waiting' | 'done' | 'slow' | 'failed';

const MESSAGES: Record<PaymentPhase, { title: string; text: string }> = {
  waiting: { title: 'Confirming your payment…', text: 'This usually takes a few seconds.' },
  done: { title: 'You’re Pro now', text: 'Search as much as you like, with no ads.' },
  slow: { title: 'Still confirming', text: 'Your bank is taking its time. Pro turns on by itself once the payment is through; you can close this.' },
  failed: { title: 'The payment didn’t go through', text: 'No money was taken. You can try again.' },
};

interface PaymentResultProps {
  checkoutRef: string;
  /** Must be stable (e.g. a state setter). */
  onPhase: (phase: PaymentPhase) => void;
  /** Leaves the result, by its button. */
  onClose: () => void;
  /** Shown under the button when the payment failed. */
  retry?: ReactNode;
}

/**
 * How a checkout went. The server asks Dodo's API (nothing the browser says counts) and turns the account Pro once
 * it's paid.
 */
export default function PaymentResult({ checkoutRef, onPhase, onClose, retry }: PaymentResultProps) {
  const [phase, setPhase] = useState<PaymentPhase>('waiting');

  useEffect(() => onPhase(phase), [phase, onPhase]);

  useEffect(() => {
    if (phase !== 'waiting') return undefined;
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;

    const poll = async () => {
      const session = getSession();
      if (!session) return;
      try {
        const status = await confirmProPayment(checkoutRef, session.token);
        if (stopped) return;
        if (status === 'paid') {
          // The page renews the token on load, so use whatever session is current now, not the one this poll began with.
          const current = getSession();
          // Keep the message up; its button reloads to clear the ads already running.
          holdAdReload();
          if (current && current.id === session.id) saveSession(await refreshAccount(current));
          if (!stopped) setPhase('done');
          return;
        }
        if (status === 'failed' || (status === 'unpaid' && Date.now() - started > UNPAID_AFTER_MS)) {
          setPhase('failed');
          return;
        }
      } catch { /* try again on the next tick */ }
      if (stopped) return;
      if (Date.now() - started > GIVE_UP_MS) setPhase('slow');
      else timer = setTimeout(poll, POLL_MS);
    };
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [phase, checkoutRef]);

  const { title, text } = MESSAGES[phase];
  return (
    <div className="flex flex-col items-center pt-2 text-center">
      <span aria-hidden="true" className="grid size-14 place-items-center rounded-full bg-marker text-marker-ink">
        {phase === 'waiting' || phase === 'slow'
          ? <span className="size-6 animate-spin rounded-full border-[2.5px] border-current border-t-transparent" />
          : phase === 'done' ? <CheckIcon size={26} /> : <WarningIcon size={26} />}
      </span>
      <h2 id="payment-title" className="title mt-5 text-[26px]">{title}</h2>
      <p role="status" className="mt-2.5 max-w-[34ch] text-[16px] text-fg-2">{text}</p>
      {phase !== 'waiting' && (phase === 'failed' && retry
        ? retry
        : <button type="button" onClick={onClose} className={`${primaryButton} mt-6 w-full`}>{phase === 'done' ? 'Continue' : 'OK'}</button>)}
    </div>
  );
}
