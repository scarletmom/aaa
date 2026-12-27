'use client';

import { useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/api';
import { openMatch, type VideoMatch } from '@/lib/finder';
import { cn } from '@/lib/cn';
import { clearSession } from '@/lib/session';
import { useUpgrade } from '../checkout/UpgradeProvider';
import { LockIcon } from '../ui/Icons';
import { proButton } from '../ui/styles';
import { searchError } from './useSearch';

interface MatchPlayerProps {
  match: VideoMatch;
  title: string;
  about: string;
}

/** Where a result that can't be played here is found. The server sends the whole link to a Pro only. */
interface Elsewhere {
  domain: string;
  link?: string;
}

function CantOpenHere({ domain, link }: Elsewhere) {
  const upgrade = useUpgrade();
  return (
    <>
      <div className="w-full max-w-[460px]">
        <p className="text-[17px] font-bold sm:text-[20px]">This video can’t open here</p>
        <p className={cn('mt-1.5 text-[15px] text-white/80', link ? 'line-clamp-2 break-all' : 'truncate')}>{link ?? domain}</p>
      </div>
      {link ? (
        <a href={link} target="_blank" rel="noopener noreferrer nofollow" className={cn(proButton, 'max-w-full')}>
          <span className="truncate">Open on {domain}</span>
        </a>
      ) : (
        <button type="button" onClick={upgrade} className={proButton}><LockIcon size={16} />Unlock the link with Pro</button>
      )}
    </>
  );
}

/** A result playing on the page: the server resolves it, then the site's player opens. Key it by match. */
export default function MatchPlayer({ match, title, about }: MatchPlayerProps) {
  const [play, setPlay] = useState('');
  const [problem, setProblem] = useState('');
  const [elsewhere, setElsewhere] = useState<Elsewhere | null>(null);
  const [attempt, setAttempt] = useState(0);
  const article = useRef<HTMLElement>(null);

  useEffect(() => {
    article.current?.focus({ preventScroll: true });
    article.current?.scrollIntoView({ block: 'start' });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    openMatch(match, controller.signal).then(setPlay, (error) => {
      if (controller.signal.aborted) return;
      // The session ended meanwhile, so the page goes back to asking to sign in.
      if (error instanceof ApiError && error.status === 401) clearSession();
      if (error instanceof ApiError && typeof error.data.domain === 'string') {
        setElsewhere({ domain: error.data.domain, link: typeof error.data.link === 'string' ? error.data.link : undefined });
      }
      setProblem(searchError(error).message);
    });
    return () => controller.abort();
  }, [match, attempt]);

  const retry = () => {
    setProblem('');
    setAttempt((count) => count + 1);
  };

  return (
    <article ref={article} tabIndex={-1} aria-label={title} className="scroll-mt-4 outline-none">
      <div className="relative -mx-4 aspect-video overflow-hidden bg-black md:mx-0 md:rounded-3xl">
        {play ? (
          <iframe
            src={`/player/?embed=1&endpoint=${encodeURIComponent(play)}`}
            title={title}
            allow="autoplay; fullscreen; picture-in-picture; encrypted-media; clipboard-write"
            allowFullScreen
            className="absolute inset-0 size-full border-0"
          />
        ) : (
          <>
            {match.thumbnail && <img src={match.thumbnail} alt="" referrerPolicy="no-referrer" className="absolute inset-0 size-full scale-110 object-cover opacity-35 blur-md" />}
            <div role={problem ? 'alert' : 'status'} className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-6 text-center text-white">
              {elsewhere ? <CantOpenHere {...elsewhere} /> : problem ? (
                <>
                  <p className="max-w-[420px] text-[16px] font-medium">{problem}</p>
                  <button type="button" onClick={retry} className="h-11 rounded-xl bg-white px-5 text-[15px] font-semibold text-black hover:bg-white/85">Try again</button>
                </>
              ) : (
                <>
                  <span aria-hidden="true" className="size-11 animate-spin rounded-full border-[3px] border-white/25 border-t-white" />
                  <p className="text-[16px] font-semibold">Getting the video…</p>
                </>
              )}
            </div>
          </>
        )}
      </div>
      <h3 className="title mt-4 line-clamp-3 text-[21px] break-words md:text-[27px]">{title}</h3>
      <p className="mt-1.5 text-[15px] text-muted first-letter:uppercase">{about}</p>
    </article>
  );
}
