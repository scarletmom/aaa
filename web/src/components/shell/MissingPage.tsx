'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { blogSlug, newAddress } from '@/lib/oldAddresses';
import { shareCode } from '@/lib/shareLink';
import PostLoader from '../blog/PostLoader';
import { primaryButton } from '../ui/styles';
import SharedVideo from './SharedVideo';

const missing = (
  <div className="flex flex-col items-center py-[14svh] text-center">
    <h1 className="title text-[clamp(30px,8vw,46px)]">This page isn’t here</h1>
    <p className="mt-3 text-[17px] text-fg-2">It may have moved or been removed.</p>
    <Link href="/" className={`${primaryButton} mt-7`}>Go to Video Search</Link>
  </div>
);

/** Any address the build has no page for: a video's short one opens it, an old one moves on, a new blog post loads, and the rest say so. */
export default function MissingPage() {
  const [state, setState] = useState<{ slug: string | null; code: string | null } | null>(null);

  useEffect(() => {
    const { pathname, hash } = window.location;
    // The link-gate token was moved out of the address already (query-parser.js).
    const search = window.LedgerQuery ?? window.location.search;
    const moved = newAddress(pathname, search);
    if (moved) {
      const params = new URLSearchParams(search);
      for (const key of ['id', 'c', 'tag', 'q']) params.delete(key);
      window.location.replace(moved + (params.size ? `?${params}` : '') + hash);
      return;
    }
    setState({ slug: blogSlug(pathname), code: shareCode(pathname) });
  }, []);

  if (!state) return <div aria-busy="true" className="min-h-[60svh]" />;
  if (state.code) return <SharedVideo code={state.code} />;
  return state.slug ? <PostLoader slug={state.slug} missing={missing} /> : missing;
}
