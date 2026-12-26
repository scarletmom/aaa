import { Mona_Sans } from 'next/font/google';

// Self-hosted at build time. The width axis gives titles their wide cut (see `title` in globals.css).
export const monaSans = Mona_Sans({ subsets: ['latin'], axes: ['wdth'], variable: '--font-mona-sans', display: 'swap' });
