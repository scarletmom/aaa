'use client';

import type { MouseEvent } from 'react';
import { cn } from '@/lib/cn';
import type { LinkGateSettings } from '@/lib/types';
import { ArrowDownIcon } from '../ui/Icons';
import { proButton } from '../ui/styles';
import { GATE_ID } from './LinkGate';
import useLinkGate from './useLinkGate';

const SCROLL_FOCUS_DELAY_MS = 600;

/** The banner above the logo on pages opened with ?token=, pointing down to the gate. */
export default function LinkBanner({ settings }: { settings?: LinkGateSettings }) {
  const gate = useLinkGate(settings);
  if (!gate) return null;
  const { problem, stepText, text } = gate;

  const jump = (event: MouseEvent) => {
    event.preventDefault();
    const box = document.getElementById(GATE_ID);
    if (!box) return;
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    box.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
    setTimeout(() => box.querySelector('button')?.focus({ preventScroll: true }), smooth ? SCROLL_FOCUS_DELAY_MS : 0);
  };

  return (
    <div
      role="region"
      aria-label="Your link"
      className={problem ? 'bg-fg text-bg' : 'bg-surface text-fg'}
    >
      <div className="page flex min-h-[150px] flex-col items-center justify-center gap-2 py-5 text-center max-sm:min-h-[128px] max-sm:py-4">
        {stepText && (
          <span className={cn('text-[13px] font-bold', problem ? 'opacity-75' : 'text-up')}>{stepText}</span>
        )}
        <span className="title text-[clamp(20px,2.4vw,26px)]">{problem || text.banner}</span>
        {!problem && (
          <a
            href={`#${GATE_ID}`}
            onClick={jump}
            className={`${proButton} mt-2`}
          >
            {text.bannerButton}<ArrowDownIcon />
          </a>
        )}
      </div>
    </div>
  );
}
