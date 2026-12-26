'use client';

import { useEffect, useRef, useState } from 'react';
import { loadTurnstile, turnstileTheme } from '@/lib/turnstile';

const NORMAL_WIDGET_WIDTH = 300;

/** Cloudflare Turnstile check. `onToken` must be stable (e.g. a state setter); it gets '' when the token lapses. */
export default function Turnstile({ onToken }: { onToken: (token: string) => void }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let remove = () => {};
    let cancelled = false;

    loadTurnstile()
      .then(({ turnstile, sitekey }) => {
        const container = containerRef.current;
        if (cancelled || !container) return;
        const widgetId = turnstile.render(container, {
          sitekey,
          theme: turnstileTheme(),
          size: container.offsetWidth < NORMAL_WIDGET_WIDTH ? 'compact' : 'flexible',
          callback: onToken,
          'expired-callback': () => onToken(''),
          'error-callback': () => onToken(''),
        });
        remove = () => turnstile.remove(widgetId);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
      remove();
      onToken('');
    };
  }, [onToken]);

  if (failed) {
    return (
      <p role="alert" className="text-center text-[14px] text-danger">
        The security check couldn&apos;t load. Check your connection and try again.
      </p>
    );
  }
  return <div ref={containerRef} className="flex min-h-[65px] w-full justify-center" />;
}
