import { channelsTabUrl, historyTabUrl, shortsTabUrl, teraboxTabUrl, videosUrl } from '@/lib/format';
import { CategoriesIcon, HistoryIcon, ShortsIcon, TeraboxIcon, VideosIcon } from '../ui/Icons';

export type VideoTab = 'home' | 'shorts' | 'terabox' | 'categories' | 'history' | null;

export const TABS = [
  { id: 'home', label: 'Videos', href: videosUrl, Icon: VideosIcon },
  { id: 'shorts', label: 'Shorts', href: shortsTabUrl, Icon: ShortsIcon },
  { id: 'terabox', label: 'Terabox', href: teraboxTabUrl, Icon: TeraboxIcon },
  { id: 'categories', label: 'Categories', href: channelsTabUrl, Icon: CategoriesIcon },
  { id: 'history', label: 'History', href: historyTabUrl, Icon: HistoryIcon },
] as const;
