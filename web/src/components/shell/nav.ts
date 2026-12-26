import { photoUrl, playerUrl, profileUrl, videosUrl } from '@/lib/format';
import { PhotoIcon, PlayerIcon, UserIcon, VideoSearchIcon, VideosIcon } from '../ui/Icons';

export const NAV = [
  { href: '/', label: 'Video Search', Icon: VideoSearchIcon },
  { href: photoUrl, label: 'Photo Search', Icon: PhotoIcon },
  { href: videosUrl, label: 'Videos', Icon: VideosIcon },
  { href: playerUrl, label: 'Player', Icon: PlayerIcon },
  { href: profileUrl, label: 'Profile', Icon: UserIcon },
] as const;
