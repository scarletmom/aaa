'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { episodeIndex, titleWithEpisode } from '@/lib/episodes';
import { channelUrl, savedTeraboxUrl, signInUrl, teraboxTabUrl, videosUrl } from '@/lib/format';
import { getSession, useHydrated, useSession } from '@/lib/session';
import {
  type CatalogVideo,
  clearHistory,
  type Episode,
  fetchHistory,
  fetchShort,
  fetchShorts,
  fetchTeraboxListing,
  fetchTeraboxPage,
  fetchVideo,
  fetchVideoPage,
  type HistoryKind,
  type HistoryPage,
  openTerabox,
  recordTeraboxView,
  removeFromHistory,
  shortsMatching,
  type TeraboxListing,
  type TeraboxPage,
  type TeraboxSort,
  type VideoPage,
} from '@/lib/videos';
import type { TeraboxLink } from '@/lib/teraboxLink';
import { useWatchPassEnd } from '@/lib/watchPass';
import PaymentReturn from '../checkout/PaymentReturn';
import { useAdsCleared } from '../shell/AdGate';
import { quietButton } from '../ui/styles';
import Catalog from './Catalog';
import CategoryView from './CategoryView';
import ChannelsView from './ChannelsView';
import HistoryView from './HistoryView';
import ShortsFeed from './ShortsFeed';
import TeraboxView from './TeraboxView';
import { type Loaded, useAccountLoad } from './useAccountLoad';
import { videoGrid } from './styles';
import type { VideoTab } from './tabs';
import VideosMenu, { besideMenu, menuMotion } from './VideosMenu';
import VideosNav from './VideosNav';
import WatchCheck from './WatchCheck';
import WatchView from './WatchView';

const UP_NEXT_LIMIT = 6;
const CATALOG_KEEP_MS = 5 * 60 * 1000;
const SEARCH_DELAY_MS = 300;

const NO_VIDEOS: CatalogVideo[] = [];

const loadPage = (request: string, token: string) => fetchVideoPage(JSON.parse(request), token);
const loadShorts = (_request: string, token: string) => fetchShorts(token);
const loadTeraboxPage = (request: string, token: string) => {
  const { page, sort } = JSON.parse(request) as { page: number; sort: TeraboxSort };
  return fetchTeraboxPage(page, sort, token);
};
const loadDetail = (id: string, token: string) => fetchVideo(id, token);
const loadHistory = (request: string, token: string) => fetchHistory((JSON.parse(request) as { page: number }).page, token);

// Module-level so they outlive the remount Next.js does when the address changes.
// Videos opened in this visit, kept off the home feed even while an older copy of its page is still shown.
const openedThisVisit = new Set<string>();
// A Terabox video picked on the History page, so the Terabox tab needn't load it when it opens with ?saved=<key>.
let savedToPlay: TeraboxListing | null = null;

const currentToken = () => getSession()?.token ?? '';

const watchTerabox = (link: TeraboxLink) => openTerabox(link.url, getSession()?.token ?? '');
const countTeraboxView = (key: string) => {
  recordTeraboxView(key, getSession()?.token ?? '').catch(() => {});
};

const loadingMessage = (
  <div role="status" aria-label="Loading" className={`${videoGrid} pt-1 pb-10`}>
    {Array.from({ length: 8 }, (_, index) => (
      <div key={index} className="animate-pulse">
        <div className="aspect-video rounded-2xl bg-surface-2" />
        <div className="mt-3 h-4 w-4/5 rounded-md bg-surface-2" />
        <div className="mt-2 h-3.5 w-1/2 rounded-md bg-surface-2" />
      </div>
    ))}
  </div>
);

function LoadProblem({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-4 py-24 text-center">
      <p className="max-w-[420px] text-[16px] text-fg-2">{message}</p>
      <button type="button" onClick={onRetry} className={quietButton}>
        Try again
      </button>
    </div>
  );
}

const loadStatus = (load: Loaded<unknown>) =>
  (load.status === 'loading' ? loadingMessage : load.status === 'error' ? <LoadProblem message={load.message} onRetry={load.retry} /> : null);

export default function VideosApp({ brand }: { brand: string }) {
  const hydrated = useHydrated();
  const session = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeId = searchParams.get('v');
  const onTerabox = !activeId && searchParams.get('tab') === 'terabox';
  const onChannels = !activeId && searchParams.get('tab') === 'channels';
  const onHistory = !activeId && searchParams.get('tab') === 'history';
  const savedKey = onTerabox ? searchParams.get('saved') : null;
  const pickedSaved = savedKey && savedToPlay?.key === savedKey ? savedToPlay : null;
  // Sent by the blog's Terabox Player page; it plays once and then leaves the address.
  const teraboxLink = onTerabox ? searchParams.get('link') ?? '' : '';
  const categorySlug = !activeId && !onTerabox && !onChannels && !onHistory ? searchParams.get('category') ?? '' : '';
  const shortId = activeId ? null : searchParams.get('short');
  const onShorts = Boolean(shortId) || (!activeId && searchParams.get('tab') === 'shorts');
  // In the address, so the channels page can link to a filtered home page and Back undoes a filter.
  const channel = searchParams.get('channel') ?? '';
  const requestedEpisode = Number(searchParams.get('ep')) || 0;
  const start = Number(searchParams.get('t')) || 0;
  const [query, setQuery] = useState('');
  const [searchWords, setSearchWords] = useState('');
  // Remembered with the filter it was turned under, so new search words or a new channel start again at page 1.
  const [pageTurn, setPageTurn] = useState({ filter: '', page: 1 });

  const allowed = Boolean(session);
  // Latched: PaymentReturn clears ?pro= from the address as soon as it shows.
  const [proReturn, setProReturn] = useState('');
  const proParam = searchParams.get('pro');
  if (!proReturn && proParam) setProReturn(proParam);

  // The videos are for members; signing in comes back to this very address.
  const signedOut = hydrated && !session;
  const address = searchParams.toString();
  useEffect(() => {
    if (signedOut) router.replace(signInUrl(`${videosUrl}${address ? `?${address}` : ''}`));
  }, [signedOut, address, router]);

  const adsCleared = useAdsCleared();
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const menuButton = useRef<HTMLButtonElement>(null);
  const guarded = useRef<HTMLDivElement>(null);
  const checked = Boolean(useWatchPassEnd());
  // Once opened it stays in place, only hidden, while the check is due again: a video then goes on where it was.
  const [opened, setOpened] = useState(false);
  if (allowed && adsCleared && checked && !opened) setOpened(true);
  // With the role, so buying Pro loads the Pro shorts and play links instead of the kept ones.
  const accountId = session && allowed && adsCleared && opened ? `${session.id || session.name}:${session.role}` : null;
  const filter = `${searchWords}\n${channel}`;
  const page = pageTurn.filter === filter ? pageTurn.page : 1;
  const setPage = (next: number) => setPageTurn({ filter, page: next });
  const pageRequest = !onShorts ? JSON.stringify({ page, query: searchWords, channel }) : null;
  const paged = useAccountLoad('page', accountId, pageRequest, loadPage, { keepMs: CATALOG_KEEP_MS });
  // The last page stays up while the next one loads.
  const [shownPage, setShownPage] = useState<VideoPage | null>(null);
  if (paged.status === 'ready' && paged.data !== shownPage) setShownPage(paged.data);
  const [categoryTurn, setCategoryTurn] = useState({ slug: '', page: 1 });
  const categoryPage = categoryTurn.slug === categorySlug ? categoryTurn.page : 1;
  const categoryRequest = categorySlug ? JSON.stringify({ page: categoryPage, query: '', channel: '', category: categorySlug }) : null;
  const categoryLoad = useAccountLoad('page', accountId, categoryRequest, loadPage, { keepMs: CATALOG_KEEP_MS });
  // Kept with its slug so another category's page never shows under this one's name.
  const [shownCategory, setShownCategory] = useState<{ slug: string; page: VideoPage } | null>(null);
  if (categoryLoad.status === 'ready' && categoryLoad.data !== shownCategory?.page) setShownCategory({ slug: categorySlug, page: categoryLoad.data });
  const categoryShown = shownCategory?.slug === categorySlug ? shownCategory.page : null;
  const shortsLoad = useAccountLoad('shorts', accountId, '', loadShorts, { keepMs: CATALOG_KEEP_MS });
  const shorts = shortsLoad.status === 'ready' ? shortsLoad.data : NO_VIDEOS;
  // A shared short can be older than the ones in the list.
  const unlistedShortId = shortId && shortsLoad.status === 'ready' && !shorts.some((short) => short.id === shortId) ? shortId : null;
  const unlistedShort = useAccountLoad('short', accountId, unlistedShortId, fetchShort, { keepMs: CATALOG_KEEP_MS });
  const [teraboxTurn, setTeraboxTurn] = useState<{ sort: TeraboxSort; page: number }>({ sort: 'trending', page: 1 });
  const teraboxRequest = onTerabox ? JSON.stringify(teraboxTurn) : null;
  const teraboxLoad = useAccountLoad('terabox', accountId, teraboxRequest, loadTeraboxPage, { keepMs: CATALOG_KEEP_MS });
  const [shownTerabox, setShownTerabox] = useState<TeraboxPage | null>(null);
  if (teraboxLoad.status === 'ready' && teraboxLoad.data !== shownTerabox) setShownTerabox(teraboxLoad.data);
  const sharedSaved = useAccountLoad('saved', accountId, savedKey && !pickedSaved ? savedKey : null, fetchTeraboxListing);
  const initialSaved = pickedSaved ?? (sharedSaved.status === 'ready' ? sharedSaved.data : null);
  const [historyTurn, setHistoryTurn] = useState({ page: 1, version: 0 });
  const historyLoad = useAccountLoad('history', accountId, onHistory ? JSON.stringify(historyTurn) : null, loadHistory);
  const [shownHistory, setShownHistory] = useState<HistoryPage | null>(null);
  if (historyLoad.status === 'ready' && historyLoad.data !== shownHistory) setShownHistory(historyLoad.data);
  // Fetched afresh on every visit: videos watched since the last one belong at the top.
  useEffect(() => {
    if (onHistory) setHistoryTurn((turn) => ({ page: 1, version: turn.version + 1 }));
  }, [onHistory]);
  // Not kept: each open counts a view and needs a fresh play endpoint.
  const detail = useAccountLoad('detail', accountId, activeId, loadDetail);

  const [reported, setReported] = useState<{ id: string; episodes: Episode[]; playing: number } | null>(null);

  const loaded = activeId && detail.status === 'ready' ? detail.data.video : null;
  const loadedId = loaded?.id;
  useEffect(() => {
    if (loadedId) openedThisVisit.add(loadedId);
  }, [loadedId]);
  const ownEpisodes = loaded && reported?.id === loaded.id ? reported : null;
  const active = loaded && ownEpisodes ? { ...loaded, episodes: ownEpisodes.episodes } : loaded;
  const episode = active ? episodeIndex(active, requestedEpisode, ownEpisodes?.playing ?? -1) : -1;
  const activeTitle = active ? titleWithEpisode(active, episode) : '';
  useEffect(() => {
    const timer = setTimeout(() => setSearchWords(query.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (activeTitle) document.title = `${activeTitle} · ${brand}`;
  }, [activeTitle, brand]);

  const search = (value: string) => {
    setQuery(value);
    if ((active || onTerabox || onChannels || onHistory || onShorts || categorySlug) && value) router.push(channel ? channelUrl(channel) : videosUrl);
  };

  const goHome = () => {
    if (!activeId && !onTerabox && !query) window.scrollTo({ top: 0, behavior: 'smooth' });
    setQuery('');
    setSearchWords('');
    setPageTurn({ filter: '', page: 1 });
  };

  const chooseChannel = (name: string) => router.push(name ? channelUrl(name) : videosUrl);

  const playFromHistory = (video: TeraboxListing) => {
    savedToPlay = video;
    router.push(savedTeraboxUrl(video.key));
  };

  const removeWatched = async (kind: HistoryKind, key: string) => {
    await removeFromHistory(kind, key, currentToken());
    if (kind === 'video') openedThisVisit.delete(key);
  };

  const clearWatched = async () => {
    await clearHistory(currentToken());
    openedThisVisit.clear();
    setHistoryTurn((turn) => ({ page: 1, version: turn.version + 1 }));
  };

  // The server already leaves watched videos out of the home feed; this covers a page fetched before they were watched.
  const unwatched = (page: VideoPage) => ({ ...page, videos: page.videos.filter((video) => !openedThisVisit.has(video.id)) });

  const filtered = Boolean(searchWords || channel);
  // Filtered results show the matching shorts once, on the first page.
  const catalogShorts = (page: VideoPage) => {
    if (!filtered) return shorts;
    return page.page === 1 ? shortsMatching(shorts, searchWords, channel) : NO_VIDEOS;
  };

  const catalogPage = shownPage && (
    <Catalog
      page={filtered ? shownPage : unwatched(shownPage)}
      shorts={catalogShorts(shownPage)}
      channel={channel}
      onChannel={chooseChannel}
      onPage={setPage}
      filtered={filtered}
      busy={paged.status === 'loading'}
    />
  );

  let content;
  if (!hydrated || !allowed || !adsCleared || !opened) {
    content = loadingMessage;
  } else if (onShorts) {
    const playable = unlistedShortId && unlistedShort.status === 'ready' ? [unlistedShort.data, ...shorts] : shorts;
    if (shortsLoad.status !== 'ready') content = loadStatus(shortsLoad);
    else if (unlistedShortId && unlistedShort.status === 'loading') content = loadingMessage;
    else if (!playable.length) content = <p className="py-24 text-center text-[16px] text-muted">There are no shorts to watch yet.</p>;
    else content = <ShortsFeed shorts={playable} startId={shortId ?? ''} />;
  } else if (activeId && detail.status !== 'ready') {
    content = loadStatus(detail);
  } else if (active && detail.status === 'ready') {
    content = <WatchView
        video={active}
        playEndpoint={detail.data.play}
        access={detail.data.access}
        fullVersion={detail.data.fullVersion}
        upNext={detail.data.related.slice(0, UP_NEXT_LIMIT)}
        moreVideos={catalogPage}
        channelPoster={shownPage?.channels.find((c) => c.name === active.channel)?.avatar || undefined}
        episode={episode}
        requestedEpisode={requestedEpisode}
        start={start}
        onEpisodes={(episodes, playing) => setReported({ id: active.id, episodes, playing })}
      />;
  } else if (onHistory) {
    content = shownHistory && historyLoad.status !== 'error'
      ? <HistoryView
          page={shownHistory}
          onPage={(page) => setHistoryTurn((turn) => ({ ...turn, page }))}
          busy={historyLoad.status === 'loading'}
          onRemove={removeWatched}
          onClear={clearWatched}
          onPlayTerabox={playFromHistory}
        />
      : loadStatus(historyLoad);
  } else if (onTerabox) {
    content = (
      <TeraboxView
        initialLink={teraboxLink}
        onInitialLink={() => router.replace(teraboxTabUrl, { scroll: false })}
        initialSaved={initialSaved}
        onInitialSaved={() => {
          savedToPlay = null;
          router.replace(teraboxTabUrl, { scroll: false });
        }}
        onWatch={watchTerabox}
        onViewed={countTeraboxView}
        listing={shownTerabox}
        listingProblem={teraboxLoad.status === 'error' ? loadStatus(teraboxLoad) : null}
        sort={teraboxTurn.sort}
        onSort={(sort) => setTeraboxTurn({ sort, page: 1 })}
        onPage={(page) => setTeraboxTurn((turn) => ({ ...turn, page }))}
        listingBusy={teraboxLoad.status === 'loading'}
      />
    );
  } else if (categorySlug) {
    content = categoryShown && categoryLoad.status !== 'error'
      ? <CategoryView
          slug={categorySlug}
          page={categoryShown}
          onPage={(next) => setCategoryTurn({ slug: categorySlug, page: next })}
          busy={categoryLoad.status === 'loading'}
        />
      : loadStatus(categoryLoad);
  } else if (onChannels) {
    content = shownPage ? <ChannelsView channels={shownPage.channels} active={channel} /> : loadStatus(paged);
  } else if (paged.status === 'error' || !shownPage) {
    content = loadStatus(paged);
  } else {
    content = catalogPage;
  }

  const activeTab: VideoTab = onTerabox ? 'terabox' : onShorts ? 'shorts' : onChannels || categorySlug ? 'categories' : onHistory ? 'history' : activeId ? null : 'home';

  return (
    <>
      <VideosMenu open={menuOpen} onClose={closeMenu} active={activeTab} onHome={goHome} buttonRef={menuButton} />
      <div className="max-md:overflow-x-clip">
        <div ref={guarded} inert={menuOpen} className={cn('page', menuMotion, menuOpen && besideMenu, opened && !checked && 'invisible')}>
          <VideosNav active={activeTab} onHome={goHome} query={query} onQuery={search} menuOpen={menuOpen} onMenu={() => setMenuOpen(true)} menuButtonRef={menuButton} />
          {activeTab === 'home' && <h1 className="sr-only">Videos</h1>}
          {content}
        </div>
      </div>
      <WatchCheck enabled={allowed && adsCleared} guarded={guarded} />
      {hydrated && session && proReturn && <PaymentReturn checkoutRef={proReturn} />}
    </>
  );
}
