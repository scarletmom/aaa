'use client';

import { keepsTap } from '@/lib/ads';
import { useCopyLink } from '@/lib/useCopyLink';
import { CheckIcon, LinkIcon } from '../ui/Icons';
import { quietButton } from '../ui/styles';

/** The phone's share sheet where there is one, otherwise copies the link. */
export default function ShareButton({ title }: { title: string }) {
  const { copied, copy } = useCopyLink();

  const share = async () => {
    const url = window.location.origin + window.location.pathname;
    if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ title, url }).catch(() => {});
      return;
    }
    await copy(url);
  };

  return <button type="button" {...keepsTap} onClick={share} className={quietButton}>{copied ? <CheckIcon /> : <LinkIcon />}{copied ? 'Copied' : 'Share'}</button>;
}
