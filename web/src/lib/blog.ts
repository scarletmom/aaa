import { cache } from 'react';
import { apiUrl } from './api';

export interface PostSummary {
  slug: string;
  title: string;
  summary: string;
  category: string;
  tags: string[];
  author: string;
  image: string;
  imageAlt: string;
  publishedAt: string;
  updatedAt: string;
}

export interface Post extends PostSummary {
  /** Paragraphs split by empty lines, with a little Markdown (see components/blog/PostBody). */
  body: string;
}

const BUILD_TIMEOUT_MS = 60 * 1000;

/**
 * Every published post, read from the server while the site is built. A server that can't be reached doesn't stop the
 * build: the blog's pages then load their posts in the browser, and the build says so.
 */
export const buildPosts = cache(async (): Promise<Post[]> => {
  const address = `${apiUrl}/api/blog/posts?full=1`;
  try {
    const response = await fetch(address, { signal: AbortSignal.timeout(BUILD_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return ((await response.json()) as { posts: Post[] }).posts;
  } catch (error) {
    console.warn(`\nBLOG: no posts from ${address} (${error instanceof Error ? error.message : error}). This build has no pages for them that search engines can read; build again once the server answers.\n`);
    return [];
  }
});

export const summaryOf = ({ body, ...summary }: Post): PostSummary => summary;

const WORDS_PER_MINUTE = 200;
export const readTime = (body: string) => Math.max(1, Math.ceil(body.split(/\s+/).length / WORDS_PER_MINUTE));
