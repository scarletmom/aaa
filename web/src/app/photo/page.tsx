import PhotoSearch from '@/components/search/PhotoSearch';
import { pageMetadata } from '@/lib/seo';
import '@/styles/film.css';

export const metadata = pageMetadata({
  title: 'Photo Search: find a video from a screenshot',
  description: 'Upload, drop or paste a screenshot and find the video it was taken from. Works with any JPG, PNG or WebP picture.',
  path: '/photo/',
});

export default function PhotoSearchPage() {
  return (
    <div className="page pt-3 pb-8 md:pt-[9svh] md:pb-16">
      <div className="mx-auto max-w-[880px]"><PhotoSearch /></div>
    </div>
  );
}
