import site from '@/data/site.json';
import { ApiError, apiRequest } from './api';
import { withWatchPass } from './watchPass';

export type SourceType = 'hls' | 'dash' | 'native';

export interface VideoSource {
  url: string;
  type: SourceType;
}

/** An episode as the embedded player reports it; its stream URL stays inside the player. */
export interface Episode {
  title: string;
  poster: string;
}

export interface CatalogVideo {
  id: string;
  /** The code in its short address (/euy2k), or ''. */
  shareCode: string;
  title: string;
  description: string;
  channel: string;
  /** The channel's category slug, for its category page; empty when the video has no category. */
  channelSlug: string;
  poster: string;
  /** A small copy of the poster for cards and lists; the poster itself when there is none. */
  thumb: string;
  tags: string[];
  publishedAt: string | null;
  /** A scheduled live stream's start; it can't be played before then. */
  startsAt: string | null;
  live: boolean;
  /** Total views; for a live stream, people watching now. */
  views: number | null;
  /** A vertical clip shown in the Shorts shelf instead of the main grid. */
  short: boolean;
  duration: string | null;
  /** Streams this page plays itself (shorts); other videos play in the embedded player from their play endpoint. */
  sources: VideoSource[];
  /** Filled in once the embedded player has loaded the video and reported them. */
  episodes: Episode[];
  /** Only Pro can play it. */
  pro: boolean;
  /** A Pro video's free version, which anyone else plays instead: its length ("10:02"), '' when unknown, or null when there is none. */
  freePreview: string | null;
}

/** A video as the API returns it; the real URL stays on the server. */
interface ApiVideo {
  tag: string;
  shareCode?: string;
  title: string;
  thumbnail: string;
  thumbnailSmall?: string;
  description: string;
  views: number;
  durationSeconds: number | null;
  createdAt: string | null;
  category: { name: string; slug?: string; avatar?: string } | null;
  pro?: boolean;
  preview?: { durationSeconds: number | null } | null;
}

const twoDigits = (value: number) => String(value).padStart(2, '0');

function formatDuration(totalSeconds: number | null): string | null {
  if (!totalSeconds || totalSeconds <= 0) return null;
  const seconds = Math.floor(totalSeconds);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = twoDigits(seconds % 60);
  return hours ? `${hours}:${twoDigits(minutes)}:${rest}` : `${minutes}:${rest}`;
}

function toCatalogVideo(video: ApiVideo): CatalogVideo {
  return {
    id: video.tag,
    shareCode: video.shareCode ?? '',
    title: video.title,
    description: video.description ?? '',
    channel: video.category?.name ?? '',
    channelSlug: video.category?.slug ?? '',
    poster: video.thumbnail ?? '',
    thumb: video.thumbnailSmall || video.thumbnail || '',
    tags: [],
    publishedAt: video.createdAt ?? null,
    startsAt: null,
    live: false,
    views: Number.isFinite(video.views) ? video.views : null,
    short: false,
    duration: formatDuration(video.durationSeconds),
    sources: [],
    episodes: [],
    pro: Boolean(video.pro),
    freePreview: video.preview ? formatDuration(video.preview.durationSeconds) ?? '' : null,
  };
}

export interface Channel {
  name: string;
  slug: string;
  avatar: string;
  /** How many published videos it has. */
  count: number;
}

export interface PageRequest {
  page: number;
  query: string;
  channel: string;
  /** A category slug; its page lists only that category's videos. */
  category?: string;
}

export interface VideoPage {
  videos: CatalogVideo[];
  page: number;
  pages: number;
  total: number;
  /** Every channel, whatever the filter, for the channel chips. */
  channels: Channel[];
}

/** For the videos themselves, which need the watch pass besides the account. */
const watchRequest = <T>(path: string, token: string) =>
  withWatchPass((pass) => apiRequest<T>(path, { token, headers: { 'X-Watch-Pass': pass } }));

/** One page of the catalogue, filtered on the server. */
export async function fetchVideoPage({ page, query, channel, category }: PageRequest, token: string): Promise<VideoPage> {
  const params = new URLSearchParams({ page: String(page) });
  if (query) params.set('q', query);
  if (channel) params.set('channel', channel);
  if (category) params.set('category', category);
  const data = await watchRequest<Partial<Omit<VideoPage, 'videos'>> & { videos: ApiVideo[] }>(`/api/videos?${params}`, token);
  const videos = data.videos.map(toCatalogVideo);
  if (data.pages !== undefined && data.channels) return { ...data, videos } as VideoPage;
  // A server from before paging ignores ?page= and sends everything: show it as one page.
  const channels = new Map<string, Channel>();
  for (const video of data.videos) {
    const name = video.category?.name;
    if (!name) continue;
    const known = channels.get(name);
    if (known) known.count += 1;
    else channels.set(name, { name, slug: video.category?.slug ?? '', avatar: video.category?.avatar ?? '', count: 1 });
  }
  const sorted = [...channels.values()].sort((a, b) => a.name.localeCompare(b.name));
  return { videos, page: 1, pages: 1, total: videos.length, channels: sorted };
}

/** Whether this viewer can play the video, and the free version they get instead when they can't. */
export interface VideoAccess {
  pro: boolean;
  locked: boolean;
  preview: { title: string; duration: string | null } | null;
}

export interface VideoDetail {
  video: CatalogVideo;
  /** A signed endpoint the player fetches for the stream (the free version's, for a locked video that has one), or ''. */
  play: string;
  access: VideoAccess;
  /** The Pro video this one is the free version of, to offer at the end. */
  fullVersion: CatalogVideo | null;
  /** The server's picks to watch next: close matches mixed with videos from other channels. */
  related: CatalogVideo[];
}

/** One video and its play endpoint. Each call counts a view. */
export async function fetchVideo(id: string, token: string): Promise<VideoDetail> {
  const detail = await watchRequest<{
    video: ApiVideo;
    play?: string;
    access?: { pro: boolean; locked: boolean; preview: { title: string; durationSeconds: number | null } | null };
    fullVersion?: ApiVideo | null;
    related?: ApiVideo[];
    same?: ApiVideo[];
    others?: ApiVideo[];
  }>(`/api/videos/${encodeURIComponent(id)}`, token);
  const preview = detail.access?.preview;
  return {
    video: toCatalogVideo(detail.video),
    play: detail.play ?? '',
    access: {
      pro: Boolean(detail.access?.pro),
      locked: Boolean(detail.access?.locked),
      preview: preview ? { title: preview.title, duration: formatDuration(preview.durationSeconds) } : null,
    },
    fullVersion: detail.fullVersion ? toCatalogVideo(detail.fullVersion) : null,
    related: (detail.related ?? [...(detail.same ?? []), ...(detail.others ?? [])]).map(toCatalogVideo),
  };
}

export type HistoryKind = 'video' | 'terabox';

/** One video in the account's watch history; it carries `video` or `terabox` according to its kind. */
export interface HistoryItem {
  kind: HistoryKind;
  key: string;
  /** The last time it was opened. */
  watchedAt: string;
  count: number;
  video?: CatalogVideo;
  terabox?: TeraboxListing;
}

export interface HistoryPage {
  items: HistoryItem[];
  page: number;
  pages: number;
  total: number;
}

export async function fetchHistory(page: number, token: string): Promise<HistoryPage> {
  const data = await apiRequest<Omit<HistoryPage, 'items'> & { items: (Omit<HistoryItem, 'video'> & { video?: ApiVideo })[] }>(
    `/api/account/history?page=${page}`,
    { token },
  );
  return { ...data, items: data.items.map((item) => ({ ...item, video: item.video && toCatalogVideo(item.video) })) };
}

export async function removeFromHistory(kind: HistoryKind, key: string, token: string): Promise<void> {
  await apiRequest('/api/account/history/remove', { method: 'POST', body: { kind, key }, token });
}

export async function clearHistory(token: string): Promise<void> {
  await apiRequest('/api/account/history/clear', { method: 'POST', token });
}

interface ApiShort {
  id: number;
  shareCode?: string;
  title: string;
  /** Empty when the short is locked for this viewer. */
  videoUrl: string;
  type?: SourceType;
  thumbnail: string;
  thumbnailSmall?: string;
  durationSeconds: number | null;
  free?: boolean;
  locked?: boolean;
  views?: number;
  createdAt: string | null;
  category: { name: string; avatar?: string } | null;
}

function shortToCatalogVideo(short: ApiShort): CatalogVideo {
  return {
    id: String(short.id),
    shareCode: short.shareCode ?? '',
    title: short.title,
    description: '',
    channel: short.category?.name ?? '',
    channelSlug: '',
    poster: short.thumbnail ?? '',
    thumb: short.thumbnailSmall || short.thumbnail || '',
    tags: [],
    publishedAt: short.createdAt ?? null,
    startsAt: null,
    live: false,
    views: short.views ?? null,
    short: true,
    duration: formatDuration(short.durationSeconds),
    sources: short.locked || !short.videoUrl ? [] : [{ url: short.videoUrl, type: short.type ?? 'native' }],
    episodes: [],
    pro: !short.free,
    freePreview: null,
  };
}

export async function recordShortView(id: string, token: string): Promise<void> {
  await apiRequest(`/api/shorts/${encodeURIComponent(id)}/view`, { method: 'POST', token });
}

/** The shorts matching search words (title or channel, as the server matches videos) and a channel. */
export function shortsMatching(shorts: CatalogVideo[], words: string, channel: string): CatalogVideo[] {
  const needle = words.toLowerCase();
  return shorts.filter((short) => (!channel || short.channel === channel) && (!needle || `${short.title} ${short.channel}`.toLowerCase().includes(needle)));
}

/** A Pro short this viewer can't play: the API sent it without its video. */
export const isLockedShort = (video: CatalogVideo) => video.short && video.pro && !video.sources.length;

/** Every live short, newest first; this page plays them itself. Without Pro, the Pro ones come locked. */
export async function fetchShorts(token: string): Promise<CatalogVideo[]> {
  const { shorts } = await watchRequest<{ shorts: ApiShort[] }>('/api/shorts', token);
  return shorts.map(shortToCatalogVideo);
}

/** One short, also one too old for `fetchShorts`. */
export async function fetchShort(id: string, token: string): Promise<CatalogVideo> {
  const { short } = await watchRequest<{ short: ApiShort }>(`/api/shorts/${encodeURIComponent(id)}`, token);
  return shortToCatalogVideo(short);
}

/** A finished video on the Terabox Videos page; its share link is resolved like a pasted one. */
export interface TeraboxListing {
  key: string;
  shareCode?: string;
  title: string;
  teraboxUrl: string;
  thumbnail: string;
  /** A small copy of the thumbnail for cards; missing or empty when there is none. */
  thumbnailSmall?: string;
  duration: string;
  views: number;
  createdAt: string | null;
}

export type TeraboxSort = 'trending' | 'popular' | 'recent';

export interface TeraboxPage {
  videos: TeraboxListing[];
  page: number;
  pages: number;
  total: number;
}

export async function fetchTeraboxPage(page: number, sort: TeraboxSort, token: string): Promise<TeraboxPage> {
  return watchRequest<TeraboxPage>(`/api/terabox/videos?page=${page}&sort=${sort}`, token);
}

export async function fetchTeraboxListing(key: string, token: string): Promise<TeraboxListing> {
  const { video } = await watchRequest<{ video: TeraboxListing }>(`/api/terabox/videos/${encodeURIComponent(key)}`, token);
  return video;
}

export async function recordTeraboxView(key: string, token: string): Promise<void> {
  await apiRequest(`/api/terabox/videos/${encodeURIComponent(key)}/view`, { method: 'POST', token });
}

export interface TeraboxVideo {
  title: string;
  poster: string;
  /** A blob: URL holding the player's endpoint JSON; its stream links carry tokens that expire after a few minutes. */
  play: string;
}

interface TeraboxFile {
  name?: unknown;
  type?: unknown;
  thumbnail?: unknown;
  subtitle_url?: unknown;
  fast_stream_url?: unknown;
}

interface TeraboxReply {
  result?: string;
  data?: { status?: string; error?: string; list?: TeraboxFile[] } | Record<string, unknown> | string;
}

const TERABOX_NOT_READY = 'Couldn’t reach Terabox. Check your connection and try again.';
const TERABOX_FAILED = 'This Terabox video couldn’t be opened. Check the link and try again in a moment.';
const TERABOX_BUSY = 'Terabox videos are busy right now. Please try again in a few hours.';
const VIDEO_EXTENSION = /\.(mp4|mkv|mov|avi|webm|m4v|ts|flv|wmv|3gp)$/i;

const httpUrl = (value: unknown) => (typeof value === 'string' && /^https?:\/\//i.test(value.trim()) ? value.trim() : '');
const heightOf = (label: string) => Number(/(\d{3,4})\s*p/i.exec(label)?.[1]) || 0;

function qualitiesOf(file: TeraboxFile) {
  const streams = file.fast_stream_url && typeof file.fast_stream_url === 'object' ? Object.entries(file.fast_stream_url) : [];
  return streams
    .map(([label, url]) => ({ label, url: httpUrl(url) }))
    .filter((quality) => quality.url)
    .sort((a, b) => heightOf(b.label) - heightOf(a.label));
}

/** One call to the Terabox worker, which gets cookies and the share's streams from Cloudflare's network. */
export const openTerabox = (url: string, token: string) => withWatchPass((pass) => askTerabox(url, token, pass));

async function askTerabox(url: string, token: string, pass: string): Promise<TeraboxVideo> {
  const endpoint = new URL(site.teraboxUrl ?? '');
  endpoint.searchParams.set('url', url);
  endpoint.searchParams.set('pass', pass);

  let response: Response;
  let reply: TeraboxReply;
  try {
    response = await fetch(endpoint, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      credentials: 'omit',
      cache: 'no-store',
    });
    reply = await response.json();
  } catch {
    throw new ApiError(TERABOX_NOT_READY, 0);
  }

  const refusal = typeof reply.data === 'object' ? (reply.data as { code?: string }).code : '';
  if (refusal === 'captcha_needed') throw new ApiError('Please complete the quick check and try again.', 403, refusal);
  if (response.status === 401) throw new ApiError('Your session has ended. Sign in again to watch Terabox links.', 401);
  if (!response.ok || reply.result !== 'OK' || typeof reply.data !== 'object' || reply.data?.status !== 'success') {
    const detail = JSON.stringify(reply.data ?? '');
    const busy = /usage_limit|"error":"rate|\b429\b/i.test(detail);
    throw new ApiError(busy ? TERABOX_BUSY : TERABOX_FAILED, response.status);
  }

  const files = Array.isArray(reply.data.list) ? (reply.data.list as TeraboxFile[]) : [];
  const file = files.find((item) => item.type === 'video' && qualitiesOf(item).length) ?? files.find((item) => qualitiesOf(item).length);
  if (!file) throw new ApiError('This Terabox link has no video to play.', 404);

  const qualities = qualitiesOf(file);
  const title = (typeof file.name === 'string' ? file.name.trim().replace(VIDEO_EXTENSION, '').slice(0, 200) : '') || 'Terabox video';
  const poster = httpUrl(file.thumbnail);
  const subtitle = httpUrl(file.subtitle_url);
  const meta = {
    title,
    poster,
    source: { url: qualities[0].url, qualities },
    ...(subtitle && { subtitles: [{ url: subtitle, label: 'Subtitles' }] }),
  };
  const play = URL.createObjectURL(new Blob([JSON.stringify(meta)], { type: 'application/json' }));
  return { title, poster, play };
}
