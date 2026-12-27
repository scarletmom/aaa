import { ApiError, apiRequest } from './api';
import { checkInCorner } from './captcha';
import { forgetSearchPass, searchPass } from './searchPass';
import { type SearchUsage, setSearchUsage } from './searchUsage';
import { getSession } from './session';

export interface ClipMedia {
  type: 'video' | 'image';
  /** Our server's copy; it allows cross-origin reads, so the page can copy a picture out of it. */
  url: string;
  /** A still for lists, or ''. */
  thumbnail: string;
}

/** What's in an Instagram reel or post. */
export interface Clip {
  id: string;
  media: ClipMedia[];
  /** The Instagram post it came from. */
  link: string;
}

/** What a result shows. Its link stays on the server, which plays it from the two ids. */
export interface VideoMatch {
  id: string;
  searchId: string;
  type: string;
  title: string;
  thumbnail: string;
  /** 0 to 100. */
  similarity: number | null;
}

/** Shows the server that a solved check stands behind a request. */
type Proof = (signal: AbortSignal) => Promise<Record<string, string>>;

const withPass: Proof = async () => ({ 'X-Search-Pass': await searchPass() });
/** A check solved for this one search. */
const withNewCheck: Proof = async (signal) => ({ 'X-Captcha-Token': await checkInCorner({ signal }) });

async function search<T>(path: string, body: unknown, prove: Proof, signal: AbortSignal): Promise<T> {
  const send = async () => {
    const headers = await prove(signal);
    signal.throwIfAborted();
    return apiRequest<T & { usage?: SearchUsage }>(path, { method: 'POST', body, signal, token: getSession()?.token, headers });
  };
  try {
    const answer = await send().catch((error) => {
      // The pass ran out, or the visitor's address changed (Wi-Fi to mobile data): get a new one and go on.
      if (!(error instanceof ApiError) || error.code !== 'captcha_needed') throw error;
      if (prove === withPass) forgetSearchPass();
      return send();
    });
    if (answer.usage) setSearchUsage(answer.usage);
    return answer;
  } catch (error) {
    if (error instanceof ApiError && error.data.usage) setSearchUsage(error.data.usage as SearchUsage);
    throw error;
  }
}

/** Gets the videos and photos behind an Instagram link. This is the search that counts for the day. */
export const loadClip = (link: string, signal: AbortSignal) => search<Clip>('/api/search/clips', { url: link }, withPass, signal);

/** Searches with a frame or photo of a loaded clip. Results come best first. */
export const searchFrame = async (clipId: string, frame: Blob, signal: AbortSignal) =>
  (await search<{ matches: VideoMatch[] }>(`/api/search/clips/${encodeURIComponent(clipId)}/matches`, frame, withNewCheck, signal)).matches;

/** Searches with a photo. Results come best first. */
export const searchPhoto = async (photo: Blob, signal: AbortSignal) =>
  (await search<{ matches: VideoMatch[] }>('/api/search/photos', photo, withNewCheck, signal)).matches;

/** Gets a result ready to watch and returns the endpoint for the player. Needs an account. */
export const openMatch = async ({ searchId, id }: VideoMatch, signal: AbortSignal) =>
  (await apiRequest<{ play: string }>(`/api/search/results/${encodeURIComponent(searchId)}/${encodeURIComponent(id)}/play`, {
    method: 'POST', signal, token: getSession()?.token,
  })).play;
