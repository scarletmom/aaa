import site from '@/data/site.json';

/** In development, on a phone that opened the site at this computer's network address, "localhost" is the phone itself. */
const reachable = (url: string) =>
  (process.env.NODE_ENV === 'development' && typeof window !== 'undefined'
    ? url.replace(/^(https?:\/\/)localhost(?=[:/]|$)/, `$1${window.location.hostname}`)
    : url);

/** NEXT_PUBLIC_API_URL points a dev build at a local server instead of the deployed one in site.json. */
export const apiUrl = reachable((process.env.NEXT_PUBLIC_API_URL || site.apiUrl || '').replace(/\/+$/, ''));

/** A failure whose message is safe to show to the user. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly data: Record<string, unknown> = {}) {
    super(message);
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST';
  /** Sent as JSON, or as it is when it's a Blob. */
  body?: unknown;
  token?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export async function apiRequest<T>(path: string, { method = 'GET', body, token, headers: extra, signal }: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', ...extra };
  if (body instanceof Blob) headers['Content-Type'] = body.type;
  else if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(apiUrl + path, {
      method,
      headers,
      body: body === undefined || body instanceof Blob ? body : JSON.stringify(body),
      credentials: 'omit',
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError('Can’t reach the server right now. Check your connection and try again.', 0);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data.error || 'Something went wrong. Please try again.', response.status, data.code, data);
  return data as T;
}
