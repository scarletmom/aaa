'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/cn';
import { videosUrl } from '@/lib/format';
import { NAV } from './nav';

/** The site's sections: a list in the side column, or a bar at the bottom on phones with Videos as a raised round button. */
export default function MainNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main"
      className="max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:h-(--tab-bar-h) max-md:border-t max-md:border-line max-md:bg-surface md:px-3 lg:px-4"
    >
      {/* Two equal columns on each side keep the middle one centred, though the first two labels are the longest. */}
      <ul className="grid max-md:mx-auto max-md:max-w-[560px] max-md:gap-x-1.5 max-md:px-2 max-[23.75rem]:gap-x-1 max-[23.75rem]:px-1 max-xs:grid-cols-[1fr_1fr_auto_1fr_1fr] xs:max-md:grid-cols-5 md:gap-1">
        {NAV.map(({ href, label, Icon }) => (
          <li key={href}>
            <Link
              href={href}
              aria-current={pathname === href ? 'page' : undefined}
              className="group flex items-center font-semibold text-muted transition-colors hover:text-fg aria-[current=page]:text-fg max-md:h-14 max-md:flex-col max-md:gap-1 max-md:pt-2 max-md:text-[11px] max-[23.75rem]:text-[10.5px] max-md:leading-4 max-md:tracking-[-0.01em] max-md:whitespace-nowrap md:h-12 md:gap-3 md:rounded-xl md:px-3 md:text-[16px] md:hover:bg-surface/60 md:aria-[current=page]:bg-surface"
            >
              <span
                className={cn(
                  'grid flex-none place-items-center rounded-full transition-colors max-md:group-aria-[current=page]:bg-marker max-md:group-aria-[current=page]:text-marker-ink',
                  href === videosUrl ? 'max-md:-mt-6.5 max-md:size-13.5 max-md:bg-fg max-md:text-bg max-md:ring-4 max-md:ring-surface' : 'max-md:h-7 max-md:w-12',
                )}
              >
                <Icon size={22} className={href === videosUrl ? 'max-md:size-6.5' : undefined} />
              </span>
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
