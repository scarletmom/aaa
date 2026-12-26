import type { MetadataRoute } from 'next';
import { buildPosts } from '@/lib/blog';
import { blogUrl, photoUrl, playerUrl, postUrl, privacyUrl, teraboxPlayerUrl } from '@/lib/format';
import { absoluteUrl } from '@/lib/site';

export const dynamic = 'force-static';

// Only pages anyone can open. The videos, the profile and signing in are left out, and marked noindex.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const posts = await buildPosts();
  return [
    ...['/', photoUrl, playerUrl, teraboxPlayerUrl, blogUrl, privacyUrl].map((path) => ({ url: absoluteUrl(path) })),
    ...posts.map((post) => ({ url: absoluteUrl(postUrl(post.slug)), lastModified: post.updatedAt })),
  ];
}
