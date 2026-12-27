'use client';

import { useCallback, useEffect, useState } from 'react';
import { searchPhoto } from '@/lib/finder';
import { type Picture, readPhoto } from '@/lib/frames';
import { checkSearchImage, imageFrom } from '@/lib/imageSearch';
import Intro from '../ui/Intro';
import { sectionTitle } from '../ui/styles';
import LimitCard from './LimitCard';
import PhotoDrop from './PhotoDrop';
import SearchView from './SearchView';
import UsageNote from './UsageNote';
import { useRecentPictures } from './useRecentPictures';
import { useSearch } from './useSearch';

/** A photo → videos with that picture. */
export default function PhotoSearch() {
  const [problem, setProblem] = useState('');
  const { search, start, pick, clear } = useSearch('photo', searchPhoto, null);
  const { recent, remember, forget } = useRecentPictures();

  const take = useCallback(async (file: File | null) => {
    if (!file) return;
    const refused = checkSearchImage(file);
    setProblem(refused ?? '');
    if (refused) return;
    try {
      const picture = await readPhoto(file);
      start(picture);
      remember(picture);
    } catch {
      setProblem('Couldn’t open that photo. Try a JPG or PNG, or take a screenshot of it.');
    }
  }, [start, remember]);

  // A photo pasted or dropped anywhere on the page.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const image = imageFrom(event.clipboardData);
      if (!image) return;
      event.preventDefault();
      take(image);
    };
    const hasFiles = (event: DragEvent) => Boolean(event.dataTransfer?.types.includes('Files'));
    const onDragOver = (event: DragEvent) => { if (hasFiles(event)) event.preventDefault(); };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      take(imageFrom(event.dataTransfer));
    };
    document.addEventListener('paste', onPaste);
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('drop', onDrop);
    return () => {
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('drop', onDrop);
    };
  }, [take]);

  const again = (picture: Picture) => {
    setProblem('');
    start(picture);
  };

  if (search) {
    return (
      <SearchView
        search={search}
        backLabel="Use another photo"
        onBack={clear}
        onPick={pick}
        onRetry={() => start(search.picture)}
        problem={search.error?.code === 'daily_limit' ? <LimitCard onSignedIn={() => start(search.picture, true)} /> : undefined}
      />
    );
  }

  return (
    <>
      <Intro title="Find a video from a photo">Use a screenshot or any picture from the video.</Intro>
      <PhotoDrop error={problem} onPhoto={take} />
      <UsageNote />
      {recent.length > 0 && (
        <section aria-labelledby="recent-title" className="mt-9">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="recent-title" className={sectionTitle}>Recent photos</h2>
            <button type="button" onClick={forget} className="-mr-3 h-11 px-3 text-[15px] font-medium text-muted hover:text-fg">Clear</button>
          </div>
          <ul className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
            {recent.map((picture, index) => (
              <li key={picture.src}>
                <button type="button" aria-label={`Search again with recent photo ${index + 1}`} onClick={() => again(picture)} className="group block aspect-square w-full overflow-hidden rounded-xl bg-film">
                  <img src={picture.src} alt="" className="size-full object-cover transition-transform duration-300 group-hover:scale-105" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
