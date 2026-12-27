'use client';

import { type ReactNode, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { captureImage, type Picture } from '@/lib/frames';
import { SearchIcon } from '../ui/Icons';
import { primaryButton } from '../ui/styles';

interface ImagePickerProps {
  src: string;
  /** The post's link, or its other videos and photos to choose from. */
  heading: ReactNode;
  onPick: (picture: Picture) => void;
  onChangeLink: () => void;
}

/** A photo of a post, to search with as it is. */
export default function ImagePicker({ src, heading, onPick, onChangeLink }: ImagePickerProps) {
  const image = useRef<HTMLImageElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  const pick = () => {
    try {
      onPick(captureImage(image.current!));
    } catch {
      setError('Couldn’t copy that photo. Take a screenshot and use Photo Search instead.');
    }
  };

  return (
    <section aria-label="Search with this photo" className="flex flex-col">
      {heading}
      <div className="grid min-h-[150px] place-items-center">
        <img
          ref={image}
          src={src}
          crossOrigin="anonymous"
          alt="Photo from the post"
          onLoad={() => setReady(true)}
          onError={() => setError('This photo couldn’t be opened. Load the link again.')}
          className={cn('max-h-[clamp(150px,calc(100svh-326px-var(--more,0px)),640px)] max-w-full rounded-2xl bg-film sm:rounded-3xl', !ready && 'invisible')}
        />
      </div>
      <button type="button" onClick={onChangeLink} className="mt-2 h-12 self-center px-3 text-[15px] font-semibold whitespace-nowrap underline-offset-4 hover:underline">New link</button>
      <p role="alert" className="text-[15px] font-medium text-fg empty:hidden">{error}</p>
      <div className="sticky bottom-(--tab-bar-h) z-10 -mx-4 bg-bg px-4 pt-2 pb-[calc(var(--tab-bump)+4px)] md:static md:mx-0 md:mt-3 md:p-0">
        <button type="button" onClick={pick} disabled={!ready} className={cn(primaryButton, 'w-full')}>
          <SearchIcon size={20} />
          Search with this photo
        </button>
      </div>
    </section>
  );
}
