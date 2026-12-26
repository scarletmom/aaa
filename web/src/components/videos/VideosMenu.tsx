'use client';

import Link from 'next/link';
import { type RefObject, useEffect, useRef } from 'react';
import { cn } from '@/lib/cn';
import { TABS, type VideoTab } from './tabs';

/** On what moves aside for the menu. */
export const besideMenu = 'max-md:translate-x-(--videos-menu-w)';
const motion = 'duration-250 ease-out motion-reduce:transition-none';
export const menuMotion = `transition-[translate] ${motion}`;
// Only on the way out does it stay visible until it's gone; on the way in it must be there at once to take the focus.
const closedMenu = `invisible -translate-x-full transition-[translate,visibility] ${motion}`;

interface VideosMenuProps {
  open: boolean;
  onClose: () => void;
  active: VideoTab;
  onHome: () => void;
  /** Gets the focus back when the menu closes. */
  buttonRef: RefObject<HTMLButtonElement | null>;
}

/** The videos pages' tabs on phones: a menu that comes in from the left and pushes the page aside. */
export default function VideosMenu({ open, onClose, active, onHome, buttonRef }: VideosMenuProps) {
  const menuRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const button = buttonRef.current;
    const menu = menuRef.current;
    (menu?.querySelector<HTMLElement>('[aria-current=page]') ?? menu?.querySelector('a'))?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    // Wider windows show the tabs on the page instead.
    const wide = window.matchMedia('(width >= 47.5rem)');
    window.addEventListener('keydown', onKey);
    wide.addEventListener('change', onClose);
    return () => {
      window.removeEventListener('keydown', onKey);
      wide.removeEventListener('change', onClose);
      button?.focus({ preventScroll: true });
    };
  }, [open, onClose, buttonRef]);

  return (
    <>
      <nav
        ref={menuRef}
        id="videos-menu"
        aria-label="Videos menu"
        data-menu-open={open || undefined}
        className={cn('fixed top-0 bottom-(--tab-bar-h) left-0 z-20 w-(--videos-menu-w) overflow-y-auto border-r border-line bg-surface p-2 md:hidden', open ? menuMotion : closedMenu)}
      >
        <ul className="grid gap-1">
          {TABS.map(({ id, label, href, Icon }) => (
            <li key={id}>
              <Link
                href={href}
                onClick={() => {
                  if (id === 'home') onHome();
                  onClose();
                }}
                aria-current={active === id ? 'page' : undefined}
                className="flex h-12 items-center gap-3 rounded-xl px-3 text-[16px] font-semibold text-muted transition-colors hover:text-fg aria-[current=page]:bg-surface-2 aria-[current=page]:text-fg"
              >
                <Icon size={20} className="flex-none" />{label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {open && <button type="button" aria-label="Close menu" onClick={onClose} className="fixed inset-y-0 right-0 left-(--videos-menu-w) z-20 bg-black/40 md:hidden" />}
    </>
  );
}
