import Link from 'next/link';
import ContentPage from '@/components/shell/ContentPage';
import TeraboxLaunch from '@/components/terabox/TeraboxLaunch';
import Intro from '@/components/ui/Intro';
import { sectionTitle } from '@/components/ui/styles';
import { postUrl, teraboxTabUrl } from '@/lib/format';
import { pageMetadata } from '@/lib/seo';
import { TERABOX_HOSTS } from '@/lib/teraboxLink';

export const metadata = pageMetadata({
  title: 'Terabox Player: watch Terabox links online',
  description: 'Paste a Terabox share link and watch the video in your browser, with no app and no download. Works with terabox.com and its mirror sites.',
  path: '/terabox/',
});

const STEPS = [
  { title: 'Copy the share link', text: 'In Terabox, open the video, press Share and copy the link.' },
  { title: 'Paste it above', text: 'With or without https:// in front.' },
  { title: 'Watch', text: 'Big files can take up to a minute to start.' },
];

export default function TeraboxPlayerPage() {
  return (
    <ContentPage>
      <div className="mx-auto max-w-[880px]">
        <Intro title="Watch Terabox videos in your browser">No app and no download.</Intro>
        <TeraboxLaunch />
        <p className="mt-3 text-[15px] text-muted">
          No link? <Link href={teraboxTabUrl} className="font-semibold text-fg underline underline-offset-4">Browse saved Terabox videos</Link>
        </p>

        <section aria-labelledby="steps-title" className="mt-12">
          <h2 id="steps-title" className={sectionTitle}>How it works</h2>
          <ol className="mt-4 grid gap-6 md:grid-cols-3">
            {STEPS.map((step, index) => (
              <li key={step.title}>
                <span aria-hidden="true" className="grid size-9 place-items-center rounded-full bg-marker text-[16px] font-bold text-marker-ink">{index + 1}</span>
                <h3 className="mt-3 text-[17px] font-semibold">{step.title}</h3>
                <p className="mt-1 text-[15.5px] text-fg-2">{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="hosts-title" className="mt-12">
          <h2 id="hosts-title" className={sectionTitle}>Sites that work</h2>
          <ul className="mt-4 flex flex-wrap gap-2">
            {TERABOX_HOSTS.map((host) => <li key={host} className="rounded-full bg-surface px-3.5 py-1.5 text-[14.5px] text-fg-2">{host}</li>)}
          </ul>
          <p className="mt-5 text-[15.5px] text-fg-2">
            A link that won’t open? See <Link href={postUrl('terabox-links-that-work')} className="font-semibold text-fg underline underline-offset-4">what each message means</Link>.
          </p>
        </section>
      </div>
    </ContentPage>
  );
}
