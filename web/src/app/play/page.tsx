import PlayerPage from '@/components/player/PlayerPage';
import ContentPage from '@/components/shell/ContentPage';
import JsonLd from '@/components/ui/JsonLd';
import { pageMetadata } from '@/lib/seo';
import { absoluteUrl } from '@/lib/site';

const description = 'Paste an HLS, DASH, MP4, WebM, FLV or MPEG-TS link and watch it in your browser, with quality, speed, subtitles and picture-in-picture.';

export const metadata = pageMetadata({ title: 'Online video player for M3U8, MPD and MP4 links', description, path: '/play/' });

export default function Page() {
  return (
    <ContentPage>
      <JsonLd
        data={{
          '@type': 'WebApplication',
          name: 'iplays.link Player',
          url: absoluteUrl('/play/'),
          description,
          applicationCategory: 'MultimediaApplication',
          operatingSystem: 'Any',
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        }}
      />
      <div className="mx-auto max-w-[960px]"><PlayerPage /></div>
    </ContentPage>
  );
}
