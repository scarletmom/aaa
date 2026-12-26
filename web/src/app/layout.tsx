import type { Metadata, Viewport } from 'next';
import { Suspense, type ReactNode } from 'react';
import AccountSync from '@/components/auth/AccountSync';
import UpgradeProvider from '@/components/checkout/UpgradeProvider';
import AppShell from '@/components/shell/AppShell';
import NavigationTracker from '@/components/shell/NavigationTracker';
import VisitTracker from '@/components/shell/VisitTracker';
import { site } from '@/lib/site';
import { monaSans } from './fonts';
import '@/styles/globals.css';

// Runs before first paint so the page never flashes the wrong theme.
const THEME_SCRIPT = `(function () {
  var theme = 'light';
  try {
    theme = localStorage.getItem('ledger-theme') ||
      (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  } catch (e) {}
  document.documentElement.setAttribute('data-theme', theme);
})();`;

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: { default: `${site.name}: ${site.tagline.toLowerCase()}`, template: `%s | ${site.name}` },
  description: site.description,
  applicationName: site.name,
};

export const viewport: Viewport = {
  colorScheme: 'light dark',
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#eaeef5' },
    { media: '(prefers-color-scheme: dark)', color: '#151821' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={monaSans.variable} suppressHydrationWarning>
      <head>
        {/* Stores ?token= and friends for this tab and trims them from the address bar (see lib/linkQuery.ts). */}
        <script src="/assets/js/query-parser.js" />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        {/* Everything of ours sits in here, so anything else in <body> is the ad tag's (see data-ads-held in globals.css). */}
        <div id="site-root" className="contents">
          <UpgradeProvider>
            <AppShell>{children}</AppShell>
          </UpgradeProvider>
          <Suspense fallback={null}>
            <NavigationTracker />
          </Suspense>
          <VisitTracker />
          <AccountSync />
        </div>
      </body>
    </html>
  );
}
