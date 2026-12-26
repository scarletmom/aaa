const MAX_BYTES = 25 * 1024 * 1024;

/** Why `file` can't be used for a search, or null if it can. */
export function checkSearchImage(file: File): string | null {
  if (!file.type.startsWith('image/')) return 'That file isn’t a picture. Try a JPG, PNG or WebP.';
  if (file.size > MAX_BYTES) return 'That picture is over 25 MB. Try a smaller one.';
  return null;
}

/** The first image in a paste or drop, if any. */
export const imageFrom = (data: DataTransfer | null) => [...(data?.files ?? [])].find((file) => file.type.startsWith('image/')) ?? null;
