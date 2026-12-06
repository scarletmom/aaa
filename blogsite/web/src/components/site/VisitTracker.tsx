'use client';

import { useEffect, useRef } from 'react';
import { detectAdBlock } from '@/lib/adBlock';
import { useCurrentPage } from '@/lib/linkQuery';
import { getSession } from '@/lib/session';

interface NetworkInformation {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
}

// Gate tokens and stream links ride at the end of the query string; they never leave the page.
const withoutSecrets = (url: string) => url.replace(/[?&](?:token|endpoint|url|startapp)=[^]*$/, '');

function visitorId(): string {
  try {
    let id = localStorage.getItem('vid') || '';
    if (!id) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem('vid', id);
    }
    return id;
  } catch {
    return '';
  }
}

function post(apiUrl: string, route: string, body: object) {
  // A plain string body is sent as text/plain, which needs no CORS preflight.
  fetch(`${apiUrl.replace(/\/+$/, '')}${route}`, {
    method: 'POST', body: JSON.stringify(body), keepalive: true, credentials: 'omit',
  }).catch(() => {});
}

/** Once per page load, so the admin can see how many visitors browse with ads blocked. */
async function reportAdBlock(apiUrl: string, path: string) {
  const { blocked, brave, network, cosmetic } = await detectAdBlock();
  if (!blocked) return;
  post(apiUrl, '/api/visit/adblock', {
    path: withoutSecrets(path),
    visitorId: visitorId(),
    account: getSession()?.token,
    brave,
    network,
    cosmetic,
  });
}

function sendVisit(apiUrl: string, path: string, referrer: string) {
  const connection = (navigator as Navigator & { connection?: NetworkInformation }).connection ?? {};
  const body = {
    path: withoutSecrets(path),
    referrer: withoutSecrets(referrer),
    visitorId: visitorId(),
    // The server checks it against a live session and records the visit under that member.
    account: getSession()?.token,
    language: navigator.language,
    screen: `${screen.width}x${screen.height}`,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    connection: { effectiveType: connection.effectiveType, downlink: connection.downlink, rtt: connection.rtt },
  };
  post(apiUrl, '/api/visit', body);
}

/** One page view per page shown, including pages opened without a reload. */
export default function VisitTracker({ apiUrl }: { apiUrl?: string }) {
  const { path } = useCurrentPage();
  const lastPath = useRef<string | null>(null);

  useEffect(() => {
    if (!path || !apiUrl || !/^https?:\/\//.test(apiUrl) || path === lastPath.current) return;
    const firstView = lastPath.current === null;
    sendVisit(apiUrl, path, lastPath.current ? window.location.origin + lastPath.current : document.referrer);
    if (firstView) reportAdBlock(apiUrl, path).catch(() => {});
    lastPath.current = path;
  }, [apiUrl, path]);

  return null;
}
