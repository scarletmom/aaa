import type { ReactNode } from 'react';
import AdGate from './AdGate';
import Brand from './Brand';
import MainNav from './MainNav';
import MoreLinks from './MoreLinks';

/** The frame every page sits in. */
export default function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="group/shell min-h-svh md:grid md:grid-cols-[208px_minmax(0,1fr)] lg:grid-cols-[248px_minmax(0,1fr)]">
      <a href="#main" className="absolute -top-14 left-3 z-40 rounded-xl bg-fg px-4 py-2 font-semibold text-bg focus:top-3">Skip to content</a>
      <div className="md:sticky md:top-0 md:flex md:h-svh md:flex-col md:overflow-y-auto md:pb-4">
        {/* On phones Videos has a bar of its own, with the logo in it. */}
        <header className="flex h-(--header-h) max-md:group-has-data-own-bar/shell:hidden items-center px-4 md:h-[84px] md:flex-none md:px-6 lg:px-7"><Brand /></header>
        <MainNav />
        <MoreLinks />
      </div>
      <div className="flex min-w-0 flex-col max-md:pb-[calc(var(--tab-bar-h)+var(--tab-bump))]">
        <main id="main" tabIndex={-1} className="flex-1 outline-none"><AdGate>{children}</AdGate></main>
      </div>
    </div>
  );
}
