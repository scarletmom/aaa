import type { ReactNode } from 'react';
import { site } from '@/lib/site';
import LinkBanner from '../link-gate/LinkBanner';
import LinkGate from '../link-gate/LinkGate';

/** The public reading pages, with the gate for links that carry ?token=. */
export default function ContentPage({ children }: { children: ReactNode }) {
  return (
    <>
      <LinkBanner settings={site.linkGate} />
      <div className="page pt-4 pb-14 md:pt-12">
        {children}
        <LinkGate settings={site.linkGate} />
      </div>
    </>
  );
}
