import VideoSearch from '@/components/search/VideoSearch';
import JsonLd from '@/components/ui/JsonLd';
import { pageMetadata } from '@/lib/seo';
import { absoluteUrl, site } from '@/lib/site';
import '@/styles/film.css';

export const metadata = pageMetadata({
  title: 'Find the full video from an Instagram reel | iplays.link',
  description: 'Paste an Instagram reel or post link, pick the frame or photo you want and find the full video it comes from. Five free searches a day, no account needed.',
  path: '/',
  fullTitle: true,
});

export default function VideoSearchPage() {
  return (
    <div className="page pt-3 pb-8 md:pt-[9svh] md:pb-16">
      <JsonLd data={{ '@type': 'WebSite', name: site.name, url: absoluteUrl('/'), description: site.description }} />
      <JsonLd data={{ '@type': 'Organization', name: site.name, url: absoluteUrl('/'), logo: absoluteUrl('/apple-icon.png') }} />
      <div className="mx-auto max-w-[880px]"><VideoSearch /></div>
    </div>
  );
}
