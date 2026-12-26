'use client';

import { useEffect, useState } from 'react';
import site from '@/data/site.json';
import { renewSession } from './renewSession';
import { getSession, type Session } from './session';

// The server's public key, built into the bundle: a key fetched at runtime could be swapped by the viewer.
function configuredKey(): { x: string; y: string } | null {
  try {
    const raw = process.env.NEXT_PUBLIC_AD_FREE_KEY;
    const key: JsonWebKey | null | undefined = raw ? JSON.parse(raw) : (site as { adFreeKey?: JsonWebKey | null }).adFreeKey;
    return key?.kty === 'EC' && key.crv === 'P-256' && key.x && key.y ? { x: key.x, y: key.y } : null;
  } catch {
    return null;
  }
}

const fromBase64Url = (value: string) =>
  Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));
const readJson = (part: string) => JSON.parse(new TextDecoder().decode(fromBase64Url(part)));

/** Whether the server's key made `signature` (ES256) for `text`. */
async function signedByServer(text: string, signature: Uint8Array<ArrayBuffer>): Promise<boolean> {
  const jwk = configuredKey();
  if (!jwk) return false;
  const message = new TextEncoder().encode(text);
  // Browsers leave crypto.subtle out on a plain http:// address, such as a phone opening the dev server.
  if (!globalThis.crypto?.subtle) {
    const { p256 } = await import('@noble/curves/nist.js');
    // lowS is a blockchain rule that half of all valid ES256 signatures don't meet.
    return p256.verify(signature, message, Uint8Array.from([4, ...fromBase64Url(jwk.x), ...fromBase64Url(jwk.y)]), { lowS: false });
  }
  const algorithm = { name: 'ECDSA', namedCurve: 'P-256' };
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', ...jwk }, algorithm, false, ['verify']);
  return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, signature, message);
}

/** The server session an account token belongs to, or ''. */
export function sessionIdOf(token: string): string {
  try {
    const { sid } = readJson(token.split('.')[1]);
    return typeof sid === 'string' ? sid : '';
  } catch {
    return '';
  }
}

/** When `pass` ends (ms), or 0 unless the server signed it for this very account and sign-in. */
async function passEnd(pass: string, accountId: string, sessionId: string): Promise<number> {
  try {
    const [header, payload, signature] = pass.split('.');
    if (!sessionId || !header || !payload || !signature || readJson(header).alg !== 'ES256') return 0;
    if (!(await signedByServer(`${header}.${payload}`, fromBase64Url(signature)))) return 0;
    const claims = readJson(payload);
    return claims.aud === 'ad-free' && claims.sub === accountId && claims.sid === sessionId ? Number(claims.exp) * 1000 : 0;
  } catch {
    return 0;
  }
}

const RENEW_WAIT_MS = 10 * 1000;
// One request is enough to tell; more would repeat for as long as the server's key and the site's don't match.
const ASK_AGAIN_AFTER_MS = 60 * 1000;
let askedAt = -Infinity;
let answer: Promise<unknown> = Promise.resolve();

/** Gets a current pass, for one that ran out or was made for an earlier sign-in. It arrives as a new session. */
function askForPass() {
  if (performance.now() - askedAt > ASK_AGAIN_AFTER_MS) {
    askedAt = performance.now();
    answer = Promise.race([renewSession(), new Promise((resolve) => setTimeout(resolve, RENEW_WAIT_MS))]);
  }
  return answer;
}

/**
 * True while the session holds an ad-free pass that checks out, false when it doesn't, null until that's known. The
 * server is asked for a current pass before a bad one counts as none, so a Pro isn't shown ads over an old pass.
 */
export function useAdFree(session: Session | null): boolean | null {
  const pass = session?.adFree ?? null;
  const accountId = session?.id ?? '';
  const sessionId = session ? sessionIdOf(session.token) : '';
  const owner = `${accountId}\n${sessionId}`;
  const [result, setResult] = useState<{ owner: string; adFree: boolean } | null>(null);

  useEffect(() => {
    if (!pass) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const settle = (adFree: boolean) => { if (!cancelled) setResult({ owner, adFree }); };
    const check = async () => {
      const left = (await passEnd(pass, accountId, sessionId)) - Date.now();
      if (cancelled) return;
      if (left > 0) {
        settle(true);
        timer = setTimeout(check, left);
        return;
      }
      await askForPass();
      // A renewed pass gets its own check, which decides instead.
      if (getSession()?.adFree === pass) settle(false);
    };
    check();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [pass, accountId, sessionId, owner]);

  if (!pass) return false;
  // The last answer stands while a renewed pass of the same sign-in is checked, so a playing video isn't interrupted.
  return result?.owner === owner ? result.adFree : null;
}

/** When a session's pass says it ends (ms), unchecked, or 0. */
export function passEndsAt(pass: string | null): number {
  try {
    return pass ? Number(readJson(pass.split('.')[1]).exp) * 1000 || 0 : 0;
  } catch {
    return 0;
  }
}
