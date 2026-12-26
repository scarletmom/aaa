import { blogUrl, playerUrl, postUrl, profileUrl, teraboxPlayerUrl } from './format';

// static-src/_redirects sends most of these on already; this covers hosts that don't read it, and the ones it can't
// express (article.html?id=). Keep the two in step.
const RENAMED: Record<string, string> = {
  'videos-page-tour': 'trending-page-tour',
  'search-and-channels': 'search-and-categories',
  'member-pro-ad-free': 'pro-ad-free',
};
const REMOVED = ['image-search-coming', 'lite-and-pro-land-on-videos', 'shorts-now-in-the-database', 'whats-new-terabox-list'];

const newPostUrl = (id: string) => (REMOVED.includes(id) ? blogUrl : postUrl(RENAMED[id] ?? id));

/** Where a page of the old blog lives now, or null for an address it never had. */
export function newAddress(pathname: string, search: string): string | null {
  const [root, kind, value] = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const params = new URLSearchParams(search);
  if (root === 'article.html') return params.get('id') ? newPostUrl(params.get('id')!) : blogUrl;
  if (root === 'section.html') return blogUrl;
  if (root === 'blog' && value === undefined && kind && (RENAMED[kind] || REMOVED.includes(kind))) return newPostUrl(kind);
  if (root !== 'pages') return null;
  if (kind === 'article' && value) return newPostUrl(value);
  if (kind === 'terabox') return teraboxPlayerUrl;
  if (kind === 'subscribe') return profileUrl;
  if (kind === 'player') return playerUrl;
  return blogUrl;
}

/** The slug in a /blog/<slug>/ address, or null. */
export const blogSlug = (pathname: string) => /^\/blog\/([a-z0-9-]+)\/?$/.exec(pathname)?.[1] ?? null;
