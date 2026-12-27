import Link from 'next/link';
import type { ReactNode } from 'react';
import Intro from '@/components/ui/Intro';
import { card, primaryButton, sectionTitle } from '@/components/ui/styles';
import { formatStaticDate, historyTabUrl } from '@/lib/format';
import { pageMetadata } from '@/lib/seo';
import { site } from '@/lib/site';

const UPDATED = '2026-12-26';

export const metadata = pageMetadata({
  title: 'Privacy and content removal',
  description: `${site.name} doesn’t host videos. How to have something of yours removed, and what we store about visitors.`,
  path: '/privacy/',
});

const removalMail = `mailto:${site.contactEmail}?${[
  ['subject', 'Please remove this'],
  ['body', `Link on ${site.name}:\n\nWhat it is and why it’s yours:\n\n`],
].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('&')}`;

const linkClass = 'font-semibold text-fg underline decoration-2 decoration-marker underline-offset-4';

const ABOUT_YOU: { name: string; text: ReactNode }[] = [
  { name: 'Account', text: 'The name you enter, your account number and your plan. We never ask for an email address or a password.' },
  { name: 'Videos you open', text: <>Your watch history, so we can show it to you. You can clear it under <Link href={historyTabUrl} className={linkClass}>History</Link>.</> },
  { name: 'Searches', text: 'How many you made today and what they found. We keep the results, not the picture you searched with.' },
  { name: 'Visits', text: 'The page, your IP address and the rough location it points to, your device and your browser. Deleted after 90 days.' },
  { name: 'Payments', text: 'The plan, the amount and the payment’s number. Dodo Payments takes the payment, so we never see your card.' },
  { name: 'On your device', text: 'Your sign-in, theme, comments, recent photos, last search and where you stopped in a video stay in your browser.' },
];

const OTHERS: { name: string; text: string }[] = [
  { name: 'Websites that host the videos', text: 'see your IP address when a video plays.' },
  { name: 'Monetag', text: 'shows the ads and may use cookies. Pro has no ads.' },
  { name: 'Cloudflare', text: 'checks that you’re a person before a search or a video.' },
  { name: 'Dodo Payments', text: 'handles payments for Pro.' },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-11">
      <h2 className={sectionTitle}>{title}</h2>
      <div className="mt-3 space-y-4 text-[16.5px] leading-relaxed text-fg-2">{children}</div>
    </section>
  );
}

export default function PrivacyPage() {
  return (
    <div className="page pt-4 pb-14 md:pt-12">
      <article className="mx-auto max-w-[720px]">
        <Intro title="Privacy and content removal">
          We don’t host videos. They’re on other websites, and we only keep details about them: the title, category, length, where the video is and a small preview picture.
        </Intro>

        <section aria-labelledby="removal-title" className={`${card} p-5 sm:p-7`}>
          <h2 id="removal-title" className={sectionTitle}>Is something here yours?</h2>
          <p className="mt-3 text-[16.5px] leading-relaxed text-fg-2">
            If a video, picture or title here belongs to you or shows you, and you want it gone, write to{' '}
            <a href={removalMail} className={`${linkClass} [overflow-wrap:anywhere]`}>{site.contactEmail}</a>. Please send:
          </p>
          <ul className="mt-3 list-disc space-y-1.5 pl-6 text-[16.5px] text-fg-2 marker:text-muted">
            <li>the link to it on {site.name}</li>
            <li>what it is and why it’s yours</li>
          </ul>
          <a href={removalMail} className={`${primaryButton} mt-6 max-sm:w-full`}>Ask us to remove it</a>
          <p className="mt-5 text-[15px] leading-relaxed text-muted">
            We’ll check it and delete what we stored. The video itself is on another website, so ask them too if you want it gone there.
          </p>
        </section>

        <Section title="What we store about you">
          <dl className="space-y-4">
            {ABOUT_YOU.map(({ name, text }) => (
              <div key={name} className="sm:grid sm:grid-cols-[160px_1fr] sm:gap-4">
                <dt className="font-semibold text-fg">{name}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
          <p>When you search with an Instagram link, its video or photos pass through our server so you can pick one to search with. We don’t save them.</p>
        </Section>

        <Section title="Who else is involved">
          <ul className="list-disc space-y-1.5 pl-6 marker:text-muted">
            {OTHERS.map(({ name, text }) => <li key={name}><strong className="font-semibold text-fg">{name}</strong> {text}</li>)}
          </ul>
        </Section>

        <Section title="Deleting your account">
          <p>
            Write to <a href={`mailto:${site.contactEmail}?subject=${encodeURIComponent('Please delete my account')}`} className={`${linkClass} [overflow-wrap:anywhere]`}>{site.contactEmail}</a> with
            the name on your account. Don’t send your account number: it works like a password. We’ll tell you how to show the account is yours.
          </p>
        </Section>

        <p className="mt-11 text-[15px] text-muted">Last updated <time dateTime={UPDATED}>{formatStaticDate(UPDATED)}</time></p>
      </article>
    </div>
  );
}
