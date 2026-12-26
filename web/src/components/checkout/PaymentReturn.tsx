'use client';

import { useCallback, useState } from 'react';
import { useHoldAds } from '@/lib/ads';
import { videosUrl } from '@/lib/format';
import Modal from '../ui/Modal';
import PaymentResult, { type PaymentPhase } from './PaymentResult';

/** On /videos/?pro=<ref>, where Dodo sends a buyer whose payment had to leave the page (a bank's check, or their own page). */
export default function PaymentReturn({ checkoutRef }: { checkoutRef: string }) {
  const [phase, setPhase] = useState<PaymentPhase>('waiting');
  const [open, setOpen] = useState(true);
  useHoldAds(open);

  const follow = useCallback((next: PaymentPhase) => {
    setPhase(next);
    // Once it's settled, drop ?pro=… and Dodo's parameters so a reload doesn't show this again; until then a reload checks again.
    if (next === 'done' || next === 'failed') window.history.replaceState(null, '', videosUrl);
  }, []);

  // Ad scripts that ran before the upgrade keep going until the page reloads.
  const close = () => (phase === 'done' ? window.location.replace(videosUrl) : setOpen(false));

  return (
    <Modal open={open} onClose={close} dismissible={phase !== 'waiting'} labelledBy="payment-title">
      <PaymentResult checkoutRef={checkoutRef} onPhase={follow} onClose={close} />
    </Modal>
  );
}
