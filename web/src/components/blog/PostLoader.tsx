'use client';

import { type ReactNode, useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api';
import type { Post } from '@/lib/blog';
import { site } from '@/lib/site';
import PostView from './PostView';

/** A post the build doesn't have yet (published since), loaded in the browser. Shows `missing` when there's no such post. */
export default function PostLoader({ slug, missing }: { slug: string; missing: ReactNode }) {
  const [post, setPost] = useState<Post | null | undefined>();

  useEffect(() => {
    let cancelled = false;
    apiRequest<{ post: Post }>(`/api/blog/posts/${encodeURIComponent(slug)}`).then(
      ({ post: loaded }) => {
        if (cancelled) return;
        document.title = `${loaded.title} | ${site.name}`;
        setPost(loaded);
      },
      () => { if (!cancelled) setPost(null); },
    );
    return () => { cancelled = true; };
  }, [slug]);

  if (post === undefined) return <div role="status" aria-label="Loading post" className="mx-auto h-[60svh] max-w-[720px] animate-pulse rounded-3xl bg-surface-2" />;
  return post ? <PostView post={post} more={[]} /> : missing;
}
