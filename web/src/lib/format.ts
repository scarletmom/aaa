const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
// Fixed time zone so the build's HTML and the browser's first render agree.
const staticDateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const dateTimeFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit',
});
export function timeAgo(iso: string): string {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  return dateFormat.format(new Date(iso));
}

export const formatStaticDate = (iso: string) => staticDateFormat.format(new Date(iso));
export const formatDateTime = (iso: string) => dateTimeFormat.format(new Date(iso));

const compactNumber = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const fullNumber = new Intl.NumberFormat('en-GB');

/** "1.2M views" on cards, "1,234,567 views" with `full`; live streams count people "watching". */
export const formatCount = (count: number) => compactNumber.format(count);

export function formatViews(count: number, { live = false, full = false } = {}): string {
  const number = full ? fullNumber.format(count) : compactNumber.format(count);
  return `${number} ${live ? 'watching' : count === 1 ? 'view' : 'views'}`;
}

export const initials = (name: string) =>
  name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();

export const photoUrl = '/photo/';
export const videosUrl = '/videos/';
export const playerUrl = '/play/';
export const profileUrl = '/profile/';
export const teraboxPlayerUrl = '/terabox/';
export const blogUrl = '/blog/';
export const privacyUrl = '/privacy/';
export const postUrl = (slug: string) => `${blogUrl}${encodeURIComponent(slug)}/`;
export const signInPageUrl = '/signin/';
/** The sign-in page, which goes on to `next` (a path on this site) afterwards. */
export const signInUrl = (next: string) => `${signInPageUrl}?next=${encodeURIComponent(next)}`;
export const teraboxTabUrl = '/videos/?tab=terabox';
/** Opens the Terabox tab and plays `link` there. Not `url=`: query-parser.js would move that out of the address. */
export const teraboxWatchUrl = (link: string) => `${teraboxTabUrl}&link=${encodeURIComponent(link)}`;
/** Opens the Terabox tab and plays a saved video there. */
export const savedTeraboxUrl = (key: string) => `${teraboxTabUrl}&saved=${encodeURIComponent(key)}`;
export const shortsTabUrl = '/videos/?tab=shorts';
export const channelsTabUrl = '/videos/?tab=channels';
export const historyTabUrl = '/videos/?tab=history';
/** Every video in one category, by its slug (the server's slug of the category name). */
export const categoryUrl = (slug: string) => `/videos/?category=${encodeURIComponent(slug)}`;
export const channelUrl = (name: string) => `/videos/?channel=${encodeURIComponent(name)}`;
export const shortUrl = (id: string) => `/videos/?short=${encodeURIComponent(id)}`;
export const videoUrl = (id: string, episode?: number) =>
  `/videos/?v=${encodeURIComponent(id)}${episode ? `&ep=${episode}` : ''}`;
