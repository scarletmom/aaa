'use client';

import { keepsTap } from '@/lib/ads';
import { cn } from '@/lib/cn';
import { shareUrl } from '@/lib/shareLink';
import { useCopyLink } from '@/lib/useCopyLink';
import { CheckIcon, LinkIcon } from '../ui/Icons';
import { quietButton } from '../ui/styles';

/** Copies the video's short address. */
export default function ShareVideoButton({ code, className }: { code: string; className?: string }) {
  const { copied, copy } = useCopyLink();
  return (
    <button type="button" {...keepsTap} onClick={() => copy(shareUrl(code))} className={cn(quietButton, className)}>
      {copied ? <CheckIcon /> : <LinkIcon />}
      <span aria-live="polite">{copied ? 'Link copied' : 'Share'}</span>
    </button>
  );
}
