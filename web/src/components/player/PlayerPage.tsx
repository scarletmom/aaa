'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import player from '@/data/player.json';
import { cn } from '@/lib/cn';
import { teraboxWatchUrl } from '@/lib/format';
import { useCurrentPage } from '@/lib/linkQuery';
import { parseTeraboxLink } from '@/lib/teraboxLink';
import { PlayIcon } from '../ui/Icons';
import Intro from '../ui/Intro';
import LinkBox from '../ui/LinkBox';
import { chip, sectionTitle } from '../ui/styles';

/** The player's own query for a link: `url=` goes last, because everything after it is read as part of the link. */
const queryFor = (url: string) => `url=${encodeURIComponent(url)}`;

/** What a link to this page asks to play (`url=` with an optional `type=` or `t=`), or ''. */
const requested = (query: string) => (/[?&]url=./.test(query) ? query.replace(/^\?/, '') : '');

function problemWith(text: string): string {
  if (!text) return 'Paste a video link first.';
  if (/^(rtmps?|rtsp|udp|rtp|srt|mms):/i.test(text)) return 'RTMP and RTSP streams can’t play in a browser. Ask for an HLS (.m3u8) or DASH (.mpd) link.';
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes('.')) return 'That doesn’t look like a video link.';
  } catch {
    return 'That doesn’t look like a video link.';
  }
  return '';
}

/** Plays any stream or file link in the site's own player (/player/), which works out the format. */
export default function PlayerPage() {
  const router = useRouter();
  const { query } = useCurrentPage();
  const [playing, setPlaying] = useState('');
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => { if (requested(query)) setPlaying(requested(query)); }, [query]);

  const show = (next: string) => {
    setError('');
    setPlaying(next);
    requestAnimationFrame(() => frame.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };

  const play = (value: string) => {
    const text = value.trim();
    const problem = problemWith(text);
    if (problem) {
      setError(problem);
      return;
    }
    const terabox = parseTeraboxLink(text);
    if ('link' in terabox) return router.push(teraboxWatchUrl(terabox.link.url));
    show(queryFor(/^https?:/i.test(text) ? text : `https://${text}`));
  };

  return (
    <>
      {playing ? <h1 className="sr-only">Player</h1> : <Intro title="Play any video link">HLS, DASH, MP4, WebM, FLV, MPEG-TS and Terabox links play right here.</Intro>}

      {playing && (
        <div ref={frame} className="-mx-4 mb-5 aspect-video scroll-mt-4 overflow-hidden bg-black md:mx-0 md:rounded-3xl">
          <iframe
            key={playing}
            src={`/player/?embed=1&${playing}`}
            title="Video player"
            allow="autoplay; fullscreen; picture-in-picture; encrypted-media; clipboard-write"
            allowFullScreen
            className="size-full border-0"
          />
        </div>
      )}

      <LinkBox
        id="stream-link"
        label={playing ? 'Play another link' : 'Video link'}
        placeholder="https://…/video.m3u8"
        value={link}
        onChange={(value) => {
          setLink(value);
          setError('');
        }}
        onSubmit={play}
        error={error}
        action={<><PlayIcon />Play</>}
      />

      <section aria-labelledby="samples-title" className="mt-9">
        <h2 id="samples-title" className={cn(sectionTitle, 'mb-3.5')}>Try a sample</h2>
        <ul className="flex flex-wrap gap-2.5">
          {player.samples.map((sample) => (
            <li key={sample.label}>
              <button type="button" onClick={() => show('endpoint' in sample && sample.endpoint ? `endpoint=${encodeURIComponent(sample.endpoint)}` : queryFor(sample.url ?? ''))} className={chip}>{sample.label}</button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="shortcuts-title" className="mt-10 pointer-coarse:hidden">
        <h2 id="shortcuts-title" className={cn(sectionTitle, 'mb-3.5')}>Keyboard shortcuts</h2>
        <dl className="grid gap-x-10 sm:grid-cols-2">
          {player.shortcuts.map(({ keys, action }) => (
            <div key={action} className="flex items-center justify-between gap-4 border-t border-line py-2.5 text-[15px]">
              <dt className="text-fg-2">{action}</dt>
              <dd className="flex gap-1.5">{keys.map((key) => <kbd key={key} className="min-w-8 rounded-lg bg-surface px-2 py-1 text-center font-sans text-[13px] font-semibold">{key}</kbd>)}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
