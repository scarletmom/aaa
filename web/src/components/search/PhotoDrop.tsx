'use client';

import { type DragEvent, useRef, useState } from 'react';
import { keepsTap } from '@/lib/ads';
import { cn } from '@/lib/cn';
import { imageFrom } from '@/lib/imageSearch';
import { PhotoIcon } from '../ui/Icons';
import { primaryButton } from '../ui/styles';

interface PhotoDropProps {
  error: string;
  onPhoto: (file: File | null) => void;
}

const corner = 'absolute size-7 border-fg-2';

/** One big empty frame to put a photo in. Pasting works anywhere on the page, so PhotoSearch handles that. */
export default function PhotoDrop({ error, onPhoto }: PhotoDropProps) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const drop = (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setOver(false);
    onPhoto(imageFrom(event.dataTransfer) ?? event.dataTransfer.files[0] ?? null);
  };

  return (
    <div>
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={cn(
          'relative grid min-h-[300px] place-items-center rounded-2xl bg-surface p-8 transition-colors sm:min-h-[400px] sm:rounded-3xl',
          over && 'bg-surface-2',
        )}
      >
        <span aria-hidden="true" className={cn(corner, 'top-5 left-5 border-t-2 border-l-2')} />
        <span aria-hidden="true" className={cn(corner, 'top-5 right-5 border-t-2 border-r-2')} />
        <span aria-hidden="true" className={cn(corner, 'bottom-5 left-5 border-b-2 border-l-2')} />
        <span aria-hidden="true" className={cn(corner, 'right-5 bottom-5 border-r-2 border-b-2')} />
        <div className="flex w-full max-w-[300px] flex-col items-center text-center">
          <PhotoIcon size={44} strokeWidth={1.4} className="text-muted" />
          <button type="button" {...keepsTap} onClick={() => input.current?.click()} className={cn(primaryButton, 'mt-6 w-full')}>Choose a photo</button>
          <p className="mt-4 text-[15px] text-muted pointer-coarse:hidden">You can also drop one here, or paste it.</p>
          <p className="mt-4 text-[15px] text-muted pointer-fine:hidden">Screenshots work well.</p>
        </div>
        <input
          ref={input}
          type="file"
          accept="image/*"
          tabIndex={-1}
          aria-label="Photo to search with"
          {...keepsTap}
          className="sr-only"
          onChange={(event) => {
            onPhoto(event.target.files?.[0] ?? null);
            event.target.value = '';
          }}
        />
      </div>
      <p role="alert" className="mt-3 text-[15px] font-medium text-danger empty:hidden">{error}</p>
    </div>
  );
}
