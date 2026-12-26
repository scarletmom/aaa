import { networkInterfaces } from 'node:os';
import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from 'next/constants';
import site from './src/data/site.json' with { type: 'json' };

/** This computer's addresses on the network, where a phone opens the dev server. */
const networkAddresses = () =>
  Object.values(networkInterfaces()).flat().flatMap((item) => (item?.family === 'IPv4' && !item.internal ? [item.address] : []));

export default function nextConfig(phase: string): NextConfig {
  // Without the key no ad-free pass verifies, so every Pro would get ads.
  if (phase === PHASE_PRODUCTION_BUILD && !(site as { adFreeKey?: unknown }).adFreeKey) {
    throw new Error('src/data/site.json needs adFreeKey: run `npm run ad-free-key` in server/ with its production env and paste the output.');
  }
  return {
    // Static HTML in out/, deployable to the same static hosts as the old site.
    output: 'export',
    trailingSlash: true,
    images: { unoptimized: true },
    reactStrictMode: true,
    turbopack: { root: import.meta.dirname },
    agentRules: false,
    // Static hosts open public/player/index.html for /player/ by themselves; the dev server needs telling.
    ...(phase === PHASE_DEVELOPMENT_SERVER && {
      // Without this the page loads there but its scripts never start.
      allowedDevOrigins: networkAddresses(),
      rewrites: async () => [
        { source: '/player/', destination: '/player/index.html' },
        { source: '/tg/', destination: '/tg/index.html' },
      ],
      // Dev stylesheets keep their file name between edits, and Safari goes on using the old copy unless told not to store it.
      headers: async () => [
        { source: '/_next/static/:file(.*\\.css)', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
      ],
    }),
  };
}
