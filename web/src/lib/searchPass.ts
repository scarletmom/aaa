import { apiRequest } from './api';
import { checkInCorner } from './captcha';

// The server gives a pass for one solved check and asks for it on every link, so visitors rarely see a check at all.
const STORAGE_KEY = 'iplays-search-pass';
const RENEW_BEFORE_MS = 60 * 1000;

interface Pass {
  value: string;
  until: number;
}

let kept: Pass | null = null;

function stored(): Pass | null {
  if (!kept) {
    try { kept = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null'); } catch { /* storage unavailable */ }
  }
  return kept && kept.until > Date.now() ? kept : null;
}

export function forgetSearchPass() {
  kept = null;
  try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* storage unavailable */ }
}

let request: Promise<string> | null = null;

async function newPass(): Promise<string> {
  const captcha = await checkInCorner();
  const { pass, expiresIn } = await apiRequest<{ pass: string; expiresIn: number }>('/api/search/pass', { method: 'POST', body: { captcha } });
  kept = { value: pass, until: Date.now() + expiresIn * 1000 - RENEW_BEFORE_MS };
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(kept)); } catch { /* kept for this page only */ }
  return pass;
}

/** The pass for loading a link, solving a check first when there isn't one. */
export function searchPass(): Promise<string> {
  const pass = stored();
  if (pass) return Promise.resolve(pass.value);
  request ||= newPass().finally(() => { request = null; });
  return request;
}
