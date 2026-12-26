import type { ReactNode } from 'react';

/** A page's heading and the line under it. */
export default function Intro({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="mb-6 sm:mb-8">
      <h1 className="title text-[clamp(30px,8.2vw,50px)]">{title}</h1>
      {children && <p className="mt-3 max-w-[52ch] text-[17px] leading-relaxed text-fg-2">{children}</p>}
    </header>
  );
}
