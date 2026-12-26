import { ApiError } from './api';
import { loadTurnstile, turnstileTheme } from './turnstile';

const TIMEOUT_MS = 2 * 60 * 1000;
const NORMAL_WIDGET_WIDTH = 300;
const FAILED = 'The security check didn’t finish. Check your connection, then try again.';

interface CheckOptions {
  /** Cloudflare wants the visitor to do something, so `box` has to be seen. */
  onAsk?: () => void;
  signal?: AbortSignal;
}

/** Solves a Turnstile check in `box`, where nothing shows unless `onAsk` is called. Its token works once. */
export async function solveCheck(box: HTMLElement, { onAsk, signal }: CheckOptions = {}): Promise<string> {
  let cleanUp = () => {};
  try {
    const { turnstile, sitekey } = await loadTurnstile();
    signal?.throwIfAborted();
    return await new Promise<string>((resolve, reject) => {
      const fail = () => reject(new Error('check failed'));
      const timer = setTimeout(fail, TIMEOUT_MS);
      signal?.addEventListener('abort', fail);
      const widgetId = turnstile.render(box, {
        sitekey,
        theme: turnstileTheme(),
        size: box.offsetWidth && box.offsetWidth < NORMAL_WIDGET_WIDTH ? 'compact' : 'flexible',
        appearance: 'interaction-only',
        callback: resolve,
        'expired-callback': fail,
        'error-callback': fail,
        'timeout-callback': fail,
        'before-interactive-callback': () => onAsk?.(),
      });
      cleanUp = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', fail);
        turnstile.remove(widgetId);
      };
    });
  } catch {
    signal?.throwIfAborted();
    throw new ApiError(FAILED, 0, 'captcha_failed');
  } finally {
    cleanUp();
  }
}

/** Solves one in a corner of the page. With `silent` it gives up rather than show itself. */
export async function checkInCorner({ silent = false, signal }: { silent?: boolean; signal?: AbortSignal } = {}): Promise<string> {
  const giveUp = new AbortController();
  const box = document.createElement('div');
  box.className = 'corner-check';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Security check');
  document.getElementById('site-root')?.append(box);
  const stop = () => giveUp.abort();
  signal?.addEventListener('abort', stop);
  try {
    return await solveCheck(box, {
      onAsk: () => (silent ? stop() : box.setAttribute('data-asking', '')),
      signal: giveUp.signal,
    });
  } finally {
    signal?.removeEventListener('abort', stop);
    box.remove();
  }
}
