'use client';

import Link from 'next/link';
import type { ComponentType } from 'react';
import { cn } from '@/lib/cn';
import { blogUrl, privacyUrl, teraboxPlayerUrl } from '@/lib/format';
import { useTheme } from '@/lib/theme';
import { ChevronIcon, MoonIcon, NewsIcon, ShieldIcon, TeraboxIcon } from '../ui/Icons';
import { card } from '../ui/styles';

/** Around a list of rows. */
export const menuClass = cn(card, 'divide-y divide-line overflow-hidden');
export const rowClass = 'flex min-h-14 w-full items-center gap-3.5 px-5 text-left text-[16px] font-medium transition-colors hover:bg-surface-2/50 sm:px-6';

export function LinkRow({ href, label, Icon }: { href: string; label: string; Icon: ComponentType<{ className?: string }> }) {
  return (
    <Link href={href} className={rowClass}>
      <Icon className="flex-none text-muted" />
      <span className="flex-1">{label}</span>
      <ChevronIcon className="text-muted" />
    </Link>
  );
}

function ThemeRow() {
  const { isDark, toggle } = useTheme();
  return (
    <button type="button" role="switch" aria-checked={isDark} onClick={toggle} className={rowClass}>
      <MoonIcon className="flex-none text-muted" />
      <span className="flex-1">Dark theme</span>
      <span aria-hidden="true" className={cn('relative h-7 w-12 flex-none rounded-full transition-colors', isDark ? 'bg-marker' : 'bg-line')}>
        <span className={cn('absolute top-1 left-1 size-5 rounded-full bg-white shadow-sm transition-transform', isDark && 'translate-x-5')} />
      </span>
    </button>
  );
}

/** What isn't a section of the main menu. On phones this is the only way to it. */
export const MoreRows = () => (
  <>
    <LinkRow href={blogUrl} label="Blog" Icon={NewsIcon} />
    <LinkRow href={teraboxPlayerUrl} label="Terabox" Icon={TeraboxIcon} />
    <LinkRow href={privacyUrl} label="Privacy & removal" Icon={ShieldIcon} />
    <ThemeRow />
  </>
);
