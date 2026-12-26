export type InstagramResult = { url: string } | { error: string };

const HOSTS = ['instagram.com', 'instagr.am'];
const VIDEO_PATH = /^\/(?:[\w.]+\/)?(?:share\/)?(?:reel|reels|p|tv)\/[\w-]+/;

/** Checks a pasted link and drops its tracking parameters. */
export function parseInstagramLink(text: string): InstagramResult {
  const trimmed = text.trim();
  if (!trimmed) return { error: 'Paste an Instagram link first.' };
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return { error: 'That doesn’t look like a link. In Instagram, tap Share, then Copy link.' };
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, '');
  if (!HOSTS.includes(host)) return { error: 'That isn’t an Instagram link.' };
  if (url.pathname.startsWith('/stories/')) return { error: 'Stories can’t be loaded. Take a screenshot and use Photo Search.' };
  const path = VIDEO_PATH.exec(url.pathname)?.[0];
  if (!path) return { error: 'This link has no video in it. Open the reel or post and copy its own link.' };
  return { url: `https://www.instagram.com${path}/` };
}
