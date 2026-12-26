import { Suspense } from 'react';
import VideosApp from '@/components/videos/VideosApp';
import { VideosBarPlaceholder } from '@/components/videos/VideosNav';
import { privatePage } from '@/lib/seo';
import { site } from '@/lib/site';

// Every video needs an account, so there's nothing here for a search engine to list.
export const metadata = privatePage('Videos');

export default function VideosPage() {
  return <Suspense fallback={<VideosBarPlaceholder />}><VideosApp brand={site.name} /></Suspense>;
}
