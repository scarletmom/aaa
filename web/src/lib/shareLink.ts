import { apiRequest } from './api';
import { savedTeraboxUrl, shortUrl, videoUrl } from './format';

// The digit tells a code from a mistyped page name; the server makes every code with one.
const SHARE_PATH = /^\/(?=[a-z]*\d)([a-z0-9]{5,16})\/?$/i;

/** The code in a video's short address (/euy2k), or null for any other address. */
export const shareCode = (pathname: string) => SHARE_PATH.exec(pathname)?.[1].toLowerCase() ?? null;

export const shareUrl = (code: string) => `${window.location.origin}/${code}`;

const ADDRESSES = { video: (key: string) => videoUrl(key), short: shortUrl, terabox: savedTeraboxUrl };

/** The full address of the video a code stands for. */
export async function sharedAddress(code: string): Promise<string> {
  const { kind, key } = await apiRequest<{ kind: keyof typeof ADDRESSES; key: string }>(`/api/share/${code}`);
  return ADDRESSES[kind](key);
}
