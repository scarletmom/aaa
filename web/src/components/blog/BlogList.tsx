'use client';

import { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api';
import type { PostSummary } from '@/lib/blog';
import { chip } from '../ui/styles';
import PostCard from './PostCard';

/** The posts from the build, brought up to date in the browser so a new post shows before the next build. */
export default function BlogList({ posts: built }: { posts: PostSummary[] }) {
  const [posts, setPosts] = useState(built);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [category, setCategory] = useState('');

  useEffect(() => {
    let cancelled = false;
    apiRequest<{ posts: PostSummary[] }>('/api/blog/posts').then(
      ({ posts: latest }) => {
        if (cancelled) return;
        setPosts(latest);
        setStatus('ready');
      },
      () => { if (!cancelled) setStatus('failed'); },
    );
    return () => { cancelled = true; };
  }, []);

  if (!posts.length) {
    if (status === 'loading') {
      return <div role="status" aria-label="Loading posts" className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((n) => <div key={n} className="h-[320px] animate-pulse rounded-3xl bg-surface-2" />)}</div>;
    }
    return <p className="py-16 text-center text-[16px] text-muted">{status === 'failed' ? 'The posts couldn’t be loaded. Reload the page to try again.' : 'No posts yet.'}</p>;
  }

  const categories = [...new Set(posts.map((post) => post.category).filter(Boolean))].sort();
  const shown = category ? posts.filter((post) => post.category === category) : posts;
  return (
    <>
      <div role="group" aria-label="Topics" className="no-scrollbar -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
        {['', ...categories].map((name) => <button key={name} type="button" aria-pressed={category === name} onClick={() => setCategory(name)} className={chip}>{name || 'All'}</button>)}
      </div>
      <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((post) => <li key={post.slug}><PostCard post={post} /></li>)}
      </ul>
    </>
  );
}
