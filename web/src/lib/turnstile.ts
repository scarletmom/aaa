import { apiRequest } from './api';
import { loadScript } from './loadScript';

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export interface TurnstileOptions {
  sitekey: string;
  theme: 'light' | 'dark';
  size: 'flexible' | 'compact';
  /** `interaction-only` stays invisible unless Cloudflare wants the visitor to do something. */
  appearance?: 'always' | 'interaction-only';
  callback: (token: string) => void;
  'expired-callback': () => void;
  'error-callback': () => void;
  'timeout-callback'?: () => void;
  'before-interactive-callback'?: () => void;
}

interface TurnstileApi {
  render(container: HTMLElement, options: TurnstileOptions): string;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

// The key must match the secret the server verifies with, so it comes from the server unless set at build time.
let siteKeyRequest: Promise<string> | null = null;
function siteKey(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  if (configured) return Promise.resolve(configured);
  siteKeyRequest ||= apiRequest<{ sitekey: string }>('/api/config').then(({ sitekey }) => sitekey);
  siteKeyRequest.catch(() => { siteKeyRequest = null; });
  return siteKeyRequest;
}

export async function loadTurnstile(): Promise<{ turnstile: TurnstileApi; sitekey: string }> {
  const [sitekey] = await Promise.all([siteKey(), loadScript(SCRIPT_SRC)]);
  if (!window.turnstile) throw new Error('Turnstile did not start');
  return { turnstile: window.turnstile, sitekey };
}

export const turnstileTheme = () => (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');
