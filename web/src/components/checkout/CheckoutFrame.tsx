'use client';

import { useEffect, useRef, useState } from 'react';
import { allowExit, leaveSite } from '@/lib/ads';
import type { Checkout } from '@/lib/pro';

const FRAME_ID = 'dodo-checkout';
// With no sign of Dodo's form after this long, the buyer is sent to the same checkout on Dodo's own page.
const LOAD_TIMEOUT_MS = 15 * 1000;

const messageOf = (data: Record<string, unknown> | undefined) => (data?.message ?? {}) as Record<string, unknown>;

/**
 * Dodo's own payment form inside our page; card details never touch our site. `onFinished` only means the form is done:
 * whether it was paid is the server's call.
 */
export default function CheckoutFrame({ checkout, onFinished }: { checkout: Checkout; onFinished: () => void }) {
  const [loading, setLoading] = useState(true);
  const finished = useRef(onFinished);
  useEffect(() => { finished.current = onFinished; });

  useEffect(() => {
    let stopped = false;
    let close = () => {};
    const openHosted = () => { if (!stopped) leaveSite(checkout.url); };
    const timer = setTimeout(openHosted, LOAD_TIMEOUT_MS);

    import('dodopayments-checkout').then(({ DodoPayments }) => {
      if (stopped) return;
      DodoPayments.Initialize({
        mode: checkout.mode,
        displayType: 'inline',
        onEvent: ({ event_type: type, data }) => {
          if (stopped) return;
          if (type === 'checkout.opened' || type === 'checkout.form_ready' || type === 'checkout.resize') {
            clearTimeout(timer);
            setLoading(false);
          }
          // The SDK goes there right after this event.
          const target = messageOf(data).redirect_to;
          if (type === 'checkout.redirect' && typeof target === 'string') allowExit(target);
          if (type === 'checkout.redirect_requested' && typeof target === 'string') {
            if (new URL(target, window.location.href).origin === window.location.origin) finished.current();
            else leaveSite(target);
          }
          if (type === 'checkout.status' || type === 'checkout.link_expired') finished.current();
        },
      });
      DodoPayments.Checkout.open({ checkoutUrl: checkout.url, elementId: FRAME_ID, options: { manualRedirect: true, showTimer: false } });
      close = () => DodoPayments.Checkout.close();
    }).catch(openHosted);

    return () => {
      stopped = true;
      clearTimeout(timer);
      close();
    };
  }, [checkout]);

  return (
    <div>
      {loading && (
        <div role="status" className="grid min-h-[280px] place-items-center text-[15px] text-muted">Loading secure payment…</div>
      )}
      <div id={FRAME_ID} className="overflow-hidden rounded-2xl" />
      <p className="mt-4 text-center text-[13.5px] text-muted">
        Payment form not working?{' '}
        <button type="button" onClick={() => leaveSite(checkout.url)} className="font-semibold text-fg underline underline-offset-2">Open it on Dodo Payments</button>
      </p>
    </div>
  );
}
