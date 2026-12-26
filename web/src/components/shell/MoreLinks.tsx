'use client';

import Link from 'next/link';
import { blogUrl, privacyUrl, teraboxPlayerUrl } from '@/lib/format';
import { useTheme } from '@/lib/theme';
import { MoonIcon, NewsIcon, ShieldIcon, SunIcon, TeraboxIcon } from '../ui/Icons';

const linkClass = 'flex h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-medium text-muted transition-colors hover:text-fg';

/** What isn't a section of its own, under the side column's sections. On phones it's in the Profile menu (profile/MenuRows.tsx). */
export default function MoreLinks() {
  const { isDark, toggle } = useTheme();
  return (
    <div className="mt-auto flex flex-col px-3 pt-6 max-md:hidden lg:px-4">
      <Link href={blogUrl} className={linkClass}><NewsIcon />Blog</Link>
      <Link href={teraboxPlayerUrl} className={linkClass}><TeraboxIcon />Terabox</Link>
      <Link href={privacyUrl} className={linkClass}><ShieldIcon />Privacy & removal</Link>
      <button type="button" onClick={toggle} className={linkClass}>
        {isDark ? <SunIcon /> : <MoonIcon />}
        {isDark ? 'Light theme' : 'Dark theme'}
      </button>
    </div>
  );
}
