/** A still picture, held as a JPEG data URL. */
export interface Picture {
  src: string;
  width: number;
  height: number;
}

const SEARCH_SIZE = 1024;

function toPicture(source: CanvasImageSource, width: number, height: number, maxSize: number, quality = 0.9): Picture {
  const scale = Math.min(1, maxSize / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return { src: canvas.toDataURL('image/jpeg', quality), width: canvas.width, height: canvas.height };
}

export const captureFrame = (video: HTMLVideoElement) => toPicture(video, video.videoWidth, video.videoHeight, SEARCH_SIZE);

export const captureImage = (image: HTMLImageElement) => toPicture(image, image.naturalWidth, image.naturalHeight, SEARCH_SIZE);

/** Turns an uploaded file upright and shrinks it. Rejects for formats the browser can't open. */
export async function readPhoto(file: Blob): Promise<Picture> {
  const bitmap = await createImageBitmap(file);
  try {
    return toPicture(bitmap, bitmap.width, bitmap.height, SEARCH_SIZE);
  } finally {
    bitmap.close();
  }
}

export async function shrinkPicture(picture: Picture, maxSize: number): Promise<Picture> {
  const image = new Image();
  image.src = picture.src;
  await image.decode();
  return toPicture(image, picture.width, picture.height, maxSize, 0.8);
}

export const pictureBlob = async (picture: Picture) => (await fetch(picture.src)).blob();

const once = (video: HTMLVideoElement, event: string, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    video.addEventListener(event, () => resolve(), { once: true, signal });
    video.addEventListener('error', () => reject(video.error), { once: true, signal });
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });

/** Reads `count` evenly spaced thumbnails from a clip with its own hidden video, so the visible one isn't disturbed. */
export async function readThumbnails(src: string, count: number, onThumbnail: (index: number, src: string) => void, signal: AbortSignal) {
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  try {
    const loaded = once(video, 'loadeddata', signal);
    video.src = src;
    // iOS holds back video data until something plays.
    video.play().then(() => video.pause(), () => {});
    await loaded;
    for (let index = 0; index < count; index += 1) {
      const seeked = once(video, 'seeked', signal);
      video.currentTime = (video.duration * (index + 0.5)) / count;
      await seeked;
      onThumbnail(index, toPicture(video, video.videoWidth, video.videoHeight, 240, 0.7).src);
    }
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}

/** 84 → "1:24"; with `tenths`, 84.36 → "1:24.3". */
export function clock(seconds: number, tenths = false): string {
  const total = Math.floor(seconds * 10 + 1e-6);
  const whole = Math.floor(total / 10);
  const base = `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
  return tenths ? `${base}.${total % 10}` : base;
}
