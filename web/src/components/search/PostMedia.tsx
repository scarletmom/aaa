import type { ClipMedia } from '@/lib/finder';
import { PhotoIcon, PlayIcon } from '../ui/Icons';

interface PostMediaProps {
  media: ClipMedia[];
  selected: number;
  onSelect: (index: number) => void;
}

/** The videos and photos of a post that has several. */
export default function PostMedia({ media, selected, onSelect }: PostMediaProps) {
  return (
    <div role="group" aria-label="Videos and photos in this post" className="no-scrollbar -mx-4 mb-3 flex overflow-x-auto px-4 md:mx-0 md:px-0">
      <div className="mx-auto flex gap-2 p-1">
        {media.map(({ type, url, thumbnail }, index) => {
          const preview = thumbnail || (type === 'image' ? url : '');
          return (
            <button
              key={url}
              type="button"
              aria-pressed={index === selected}
              aria-label={`${type === 'video' ? 'Video' : 'Photo'} ${index + 1} of ${media.length}`}
              onClick={() => onSelect(index)}
              className="relative grid size-16 flex-none place-items-center overflow-hidden rounded-xl bg-film text-white opacity-70 transition-opacity hover:opacity-100 aria-pressed:opacity-100 aria-pressed:ring-3 aria-pressed:ring-marker"
            >
              {preview
                ? <img src={preview} alt="" crossOrigin="anonymous" className="absolute inset-0 size-full object-cover" />
                : type === 'image' && <PhotoIcon size={22} />}
              {type === 'video' && <span className="relative grid size-7 place-items-center rounded-full bg-[#05060a]/70"><PlayIcon size={14} /></span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
