import {
  ArrowDown, ArrowLeft, Check, ChevronRight, Clapperboard, ClipboardPaste, CloudDownload, Copy, Crown, Eye, EyeOff, History,
  Image, KeyRound, LayoutGrid, Link2, LockKeyhole, LogOut, type LucideIcon, type LucideProps, Maximize, Menu, Minimize, MonitorPlay, Moon, Newspaper, Pause,
  Play, Receipt, ScanSearch, Search, ShieldCheck, Smartphone, Sun, ThumbsUp, TriangleAlert, User, Volume2, VolumeX, X,
} from 'lucide-react';

/** One size per icon, so the same icon looks the same everywhere unless a place asks for another. */
const icon = (Icon: LucideIcon, size: number, defaults: LucideProps = {}) => {
  const Sized = (props: LucideProps) => <Icon size={size} aria-hidden="true" {...defaults} {...props} />;
  Sized.displayName = Icon.displayName;
  return Sized;
};
const solid: LucideProps = { fill: 'currentColor', strokeWidth: 1.5 };

export const VideoSearchIcon = icon(ScanSearch, 22);
export const PhotoIcon = icon(Image, 22);
export const PlayerIcon = icon(MonitorPlay, 22);
export const UserIcon = icon(User, 22);

export const ArrowDownIcon = icon(ArrowDown, 14);
export const BackIcon = icon(ArrowLeft, 18);
export const CategoriesIcon = icon(LayoutGrid, 18);
export const CheckIcon = icon(Check, 16);
export const ChevronIcon = icon(ChevronRight, 18);
export const CloseIcon = icon(X, 18);
export const CopyIcon = icon(Copy, 16);
export const CrownIcon = icon(Crown, 16);
export const ExitFullscreenIcon = icon(Minimize, 16);
export const EyeIcon = icon(Eye, 20);
export const EyeOffIcon = icon(EyeOff, 20);
export const FullscreenIcon = icon(Maximize, 16);
export const HistoryIcon = icon(History, 18);
export const KeyIcon = icon(KeyRound, 18);
export const LinkIcon = icon(Link2, 16);
export const LockIcon = icon(LockKeyhole, 16);
export const LogOutIcon = icon(LogOut, 18);
export const MenuIcon = icon(Menu, 24);
export const MoonIcon = icon(Moon, 18);
export const MutedIcon = icon(VolumeX, 16);
export const NewsIcon = icon(Newspaper, 18);
export const PasteIcon = icon(ClipboardPaste, 16);
export const PauseIcon = icon(Pause, 18, solid);
export const PlayIcon = icon(Play, 18, solid);
export const ReceiptIcon = icon(Receipt, 18);
export const SearchIcon = icon(Search, 18);
export const ShieldIcon = icon(ShieldCheck, 18);
export const ShortsIcon = icon(Smartphone, 18);
export const SunIcon = icon(Sun, 18);
export const TeraboxIcon = icon(CloudDownload, 18);
export const ThumbUpIcon = icon(ThumbsUp, 16);
export const VideosIcon = icon(Clapperboard, 18);
export const VolumeIcon = icon(Volume2, 16);
export const WarningIcon = icon(TriangleAlert, 20);
