'use client';

import Link from 'next/link';
import { type Ref, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { cn } from '@/lib/cn';
import { photoUrl } from '@/lib/format';
import Brand from '../shell/Brand';
import { CloseIcon, MenuIcon, PhotoIcon, SearchIcon } from '../ui/Icons';
import { chip, iconButton } from '../ui/styles';
import { TABS, type VideoTab } from './tabs';

const bar = 'group/bar flex items-center gap-1 max-md:h-(--header-h)';
const menuButton = cn(iconButton, '-ml-2.5 text-fg md:hidden');
const searchButton = cn(iconButton, '-mr-2.5 ml-auto text-fg md:hidden');

/** The phone bar before the page has started, so the logo doesn't move when it does. */
export const VideosBarPlaceholder = () => (
  <div data-own-bar className={cn('page md:hidden', bar)}>
    <span className={menuButton}><MenuIcon /></span>
    <Brand />
    <span className={searchButton}><SearchIcon size={22} /></span>
  </div>
);

interface VideosNavProps {
  active: VideoTab;
  onHome: () => void;
  query: string;
  onQuery: (query: string) => void;
  menuOpen: boolean;
  onMenu: () => void;
  menuButtonRef: Ref<HTMLButtonElement>;
}

/**
 * The top of the videos pages: search and tabs. Phones get one line with the logo in it: their tabs are behind the menu
 * button (VideosMenu), and the search box behind its icon. The Shorts feed's height sums rely on this height.
 */
export default function VideosNav({ active, onHome, query, onQuery, menuOpen, onMenu, menuButtonRef }: VideosNavProps) {
  const [opened, setOpened] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const searchIcon = useRef<HTMLButtonElement>(null);
  // Search words that are still applied stay in view.
  const searching = opened || Boolean(query);

  const openSearch = () => {
    // iPhones only bring up the keyboard for a focus made during the tap itself.
    flushSync(() => setOpened(true));
    input.current?.focus();
  };

  const closeSearch = () => {
    flushSync(() => {
      setOpened(false);
      onQuery('');
    });
    searchIcon.current?.focus();
  };

  return (
    <div data-own-bar className="pb-2 md:pt-8 md:pb-4">
      <div className={bar}>
        <button ref={menuButtonRef} type="button" onClick={onMenu} aria-label="Videos menu" aria-expanded={menuOpen} aria-controls="videos-menu" className={menuButton}><MenuIcon /></button>
        <Brand className={cn('mr-2.5 md:hidden', searching && 'max-xs:hidden')} />
        <button ref={searchIcon} type="button" onClick={openSearch} aria-label="Search videos" className={cn(searchButton, searching && 'hidden')}><SearchIcon size={22} /></button>
        <div role="search" className={cn('flex h-11 min-w-0 flex-1 items-center rounded-2xl border border-line bg-surface pl-3 text-muted transition-colors focus-within:border-fg md:mb-3 md:h-12 md:max-w-[520px] md:pl-4', !searching && 'max-md:hidden')}>
          <SearchIcon className="mr-2 flex-none md:mr-2.5" />
          <label htmlFor="video-search" className="sr-only">Search videos</label>
          <input
            id="video-search"
            ref={input}
            type="search"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
              else if (event.key === 'Escape') closeSearch();
            }}
            onBlur={() => setOpened(false)}
            placeholder="Search videos"
            autoComplete="off"
            enterKeyHint="search"
            className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-fg outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
          />
          {/* Keeps the box focused, or losing the focus would close it before the tap counts. */}
          <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={closeSearch} aria-label={query ? 'Clear search' : 'Close search'} className={cn(iconButton, !query && 'md:hidden')}><CloseIcon /></button>
          {!query && <Link href={photoUrl} aria-label="Search with a photo" title="Search with a photo" className={cn(iconButton, 'max-md:hidden')}><PhotoIcon size={20} /></Link>}
        </div>
      </div>
      <nav aria-label="Videos" className="max-md:hidden">
        <ul className="flex gap-2">
          {TABS.map(({ id, label, href, Icon }) => (
            <li key={id}>
              <Link href={href} onClick={id === 'home' ? onHome : undefined} aria-current={active === id ? 'page' : undefined} className={cn(chip, 'px-3.5')}>
                <Icon size={17} />{label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
