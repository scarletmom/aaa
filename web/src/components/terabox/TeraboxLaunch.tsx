'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { teraboxWatchUrl } from '@/lib/format';
import { parseTeraboxLink } from '@/lib/teraboxLink';
import { PlayIcon } from '../ui/Icons';
import LinkBox from '../ui/LinkBox';

/** Checks the link here, then plays it on the videos page's Terabox tab (which asks a guest to sign in first). */
export default function TeraboxLaunch() {
  const router = useRouter();
  const [link, setLink] = useState('');
  const [error, setError] = useState('');

  const open = (text: string) => {
    const result = parseTeraboxLink(text);
    if ('error' in result) setError(result.error);
    else router.push(teraboxWatchUrl(result.link.url));
  };

  return (
    <LinkBox
      id="terabox-launch-link"
      label="Terabox link"
      placeholder="terabox.com/s/…"
      value={link}
      onChange={(value) => {
        setLink(value);
        setError('');
      }}
      onSubmit={open}
      error={error}
      action={<><PlayIcon />Watch</>}
    />
  );
}
