'use client';

import Link from 'next/link';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import type { VideoMatch } from '@/lib/finder';
import { videosUrl } from '@/lib/format';
import { useHydrated, useSession } from '@/lib/session';
import AuthDialog from '../auth/AuthDialog';
import { LockIcon, PlayIcon } from '../ui/Icons';
import { card, largeQuietButton, primaryButton, quietButton } from '../ui/styles';
import MarkerLoop from './MarkerLoop';
import MatchPlayer from './MatchPlayer';
import type { Search } from './useSearch';

/** "Video, 92% match". The type "iframe" only tells the server how to play it. */
const about = ({ type, similarity }: VideoMatch) => [/^iframe$/i.test(type) ? '' : type, similarity !== null && `${Math.round(similarity)}% match`].filter(Boolean).join(', ');
const titleOf = (match: VideoMatch) => match.title || 'Untitled';

function Poster({ match, locked, className }: { match: VideoMatch; locked: boolean; className?: string }) {
  return (
    <span className={cn('relative block aspect-video overflow-hidden bg-film', className)}>
      {match.thumbnail && <img src={match.thumbnail} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="absolute inset-0 size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />}
      {locked && <span className="absolute right-2 bottom-2 grid size-8 place-items-center rounded-full bg-[#05060a]/80 text-white"><LockIcon size={15} /></span>}
    </span>
  );
}

interface MatchProps {
  match: VideoMatch;
  /** Watching needs an account. */
  locked: boolean;
  onWatch: () => void;
}

function BestMatch({ match, locked, onWatch }: MatchProps) {
  return (
    <article className={cn(card, 'grid overflow-hidden lg:grid-cols-[1.35fr_1fr]')}>
      <button type="button" onClick={onWatch} tabIndex={-1} aria-hidden="true" className="group block min-w-0 text-left">
        <Poster match={match} locked={locked} className="lg:aspect-auto lg:h-full lg:min-h-[290px]" />
      </button>
      <div className="flex min-w-0 flex-col justify-center p-5 sm:p-7">
        <p className="text-[15px] text-muted first-letter:uppercase">{about(match)}</p>
        <h3 className="title mt-1.5 line-clamp-4 text-[24px] break-words sm:text-[28px]">{titleOf(match)}</h3>
        <button type="button" onClick={onWatch} className={cn(primaryButton, 'mt-6 w-full')}>
          {locked ? <LockIcon size={18} /> : <PlayIcon />}
          {locked ? 'Sign in to watch' : 'Watch'}
        </button>
      </div>
    </article>
  );
}

const OtherMatch = ({ match, locked, onWatch }: MatchProps) => (
  <li>
    <button type="button" onClick={onWatch} className="group grid w-full grid-cols-[42%_1fr] items-center gap-4 text-left lg:block">
      <Poster match={match} locked={locked} className="rounded-xl" />
      <span className="block min-w-0 lg:mt-3">
        <span className="line-clamp-2 text-[16px] leading-snug font-semibold break-words underline-offset-4 group-hover:underline">{titleOf(match)}</span>
        <span className="mt-1 block text-[14px] text-muted first-letter:uppercase">{about(match)}</span>
      </span>
    </button>
  </li>
);

interface SearchViewProps {
  search: Search;
  /** What the way back is called: "Change frame" or "Use another photo". */
  backLabel: string;
  onBack: () => void;
  onRetry: () => void;
  /** Shown instead of the error text, e.g. for the daily limit. */
  problem?: ReactNode;
}

export default function SearchView({ search, backLabel, onBack, onRetry, problem }: SearchViewProps) {
  const { picture, status, matches, error } = search;
  const hydrated = useHydrated();
  const signedIn = Boolean(useSession()) || !hydrated;
  /** What a guest wants to watch, while they sign in. */
  const [wanted, setWanted] = useState<VideoMatch | null>(null);
  const [picked, setPicked] = useState<VideoMatch | null>(null);
  // A pick from an earlier search doesn't count.
  const playing = signedIn && picked && matches.includes(picked) ? picked : null;
  const watch = (match: VideoMatch) => (signedIn ? setPicked(match) : setWanted(match));
  const best = playing ? null : matches[0];
  const others = matches.filter((match) => match !== playing && match !== best);
  const heading = useRef<HTMLHeadingElement>(null);
  const searching = status === 'searching';
  const scale = Math.min((searching ? 300 : 104) / picture.width, (searching ? 320 : 104) / picture.height);
  const [width, height] = [picture.width * scale, picture.height * scale];

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [status]);

  const photo = (
    <div className="relative flex-none" style={{ width, height }}>
      <img src={picture.src} alt="The picture you’re searching with" className="size-full rounded-lg object-cover" />
      <MarkerLoop key={status} width={width + 26} height={height + 26} searching={searching} className="absolute -top-[13px] -left-[13px]" />
    </div>
  );

  if (searching) {
    return (
      <section aria-label="Search" className="flex min-h-[60svh] flex-col items-center justify-center gap-10 text-center">
        {photo}
        <div>
          <h2 ref={heading} tabIndex={-1} className="title text-[24px] outline-none sm:text-[28px]">Looking for this picture</h2>
          <button type="button" onClick={onBack} className={cn(quietButton, 'mt-5')}>Cancel</button>
        </div>
      </section>
    );
  }

  const title = error ? 'The search didn’t finish' : matches.length === 0 ? 'No match yet' : `Found ${matches.length} ${matches.length === 1 ? 'match' : 'matches'}`;
  return (
    <section aria-label="Search">
      <div className="mb-4 flex items-center gap-6 py-4 pl-3">
        {photo}
        <div className="min-w-0">
          <h2 ref={heading} tabIndex={-1} className="title text-[24px] outline-none sm:text-[32px]">{title}</h2>
          <button type="button" onClick={onBack} className={cn(quietButton, 'mt-3.5')}>{backLabel}</button>
        </div>
      </div>

      {error && (problem ?? (
        <div>
          <p role="alert" className="text-[16px] text-fg-2">{error.message}</p>
          <button type="button" onClick={onRetry} className={cn(primaryButton, 'mt-5')}>Search again</button>
        </div>
      ))}
      {!error && matches.length === 0 && (
        <div>
          <p className="max-w-[48ch] text-[16px] text-fg-2">Nothing turned up for this picture. Try one that shows the whole scene, without text or stickers over it.</p>
          <Link href={videosUrl} className={cn(largeQuietButton, 'mt-5')}>Browse videos</Link>
        </div>
      )}
      {playing && <MatchPlayer key={playing.id} match={playing} title={titleOf(playing)} about={about(playing)} />}
      {best && <BestMatch match={best} locked={!signedIn} onWatch={() => watch(best)} />}
      {others.length > 0 && (
        <ul className="mt-6 grid gap-5 lg:grid-cols-3">
          {others.map((match) => <OtherMatch key={match.id} match={match} locked={!signedIn} onWatch={() => watch(match)} />)}
        </ul>
      )}
      <AuthDialog open={Boolean(wanted)} onClose={() => setWanted(null)} onSignedIn={() => setPicked(wanted)} initialMode="register" />
    </section>
  );
}
