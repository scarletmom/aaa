'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ApiError } from '@/lib/api';
import { videosUrl } from '@/lib/format';
import { sharedAddress } from '@/lib/shareLink';
import { site } from '@/lib/site';
import { primaryButton } from '../ui/styles';

/** A video's short address (/euy2k): goes on to the video. */
export default function SharedVideo({ code }: { code: string }) {
  const router = useRouter();
  const [problem, setProblem] = useState<{ message: string; gone: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    document.title = site.name;
    sharedAddress(code).then(
      (address) => { if (!cancelled) router.replace(address); },
      (error) => {
        if (cancelled) return;
        const known = error instanceof ApiError;
        setProblem({ message: known ? error.message : 'Something went wrong. Please try again.', gone: known && error.status === 404 });
      },
    );
    return () => { cancelled = true; };
  }, [code, router, attempt]);

  const retry = () => {
    setProblem(null);
    setAttempt((count) => count + 1);
  };

  if (!problem) {
    return (
      <div role="status" className="flex min-h-[60svh] flex-col items-center justify-center gap-4">
        <span aria-hidden="true" className="size-11 animate-spin rounded-full border-[3px] border-line border-t-fg" />
        <p className="text-[16px] font-semibold">Opening the video…</p>
      </div>
    );
  }

  return (
    <div role="alert" className="flex flex-col items-center py-[14svh] text-center">
      <h1 className="title text-[clamp(30px,8vw,46px)]">{problem.gone ? 'This video isn’t here' : 'This video didn’t open'}</h1>
      <p className="mt-3 text-[17px] text-fg-2">{problem.gone ? 'It may have been removed, or the link is mistyped.' : problem.message}</p>
      {problem.gone
        ? <Link href={videosUrl} className={`${primaryButton} mt-7`}>Go to Videos</Link>
        : <button type="button" onClick={retry} className={`${primaryButton} mt-7`}>Try again</button>}
    </div>
  );
}
