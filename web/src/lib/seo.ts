import type { Metadata } from 'next';
import { site } from './site';

export const SHARE_IMAGE = { url: '/og.png', width: 1200, height: 630, alt: `${site.name}: ${site.tagline.toLowerCase()}` };

interface PageMeta {
  title: string;
  description: string;
  path: string;
  /** The whole title, without the site's name after it. */
  fullTitle?: boolean;
}

/** Title, description, canonical address and share cards for a page search engines may list. */
export function pageMetadata({ title, description, path, fullTitle = false }: PageMeta): Metadata {
  return {
    title: fullTitle ? { absolute: title } : title,
    description,
    alternates: { canonical: path },
    openGraph: { title, description, url: path, siteName: site.name, type: 'website', locale: 'en', images: [SHARE_IMAGE] },
    twitter: { card: 'summary_large_image', title, description, images: [SHARE_IMAGE] },
  };
}

/** For pages that are only useful to the person signed in. */
export const privatePage = (title: string): Metadata => ({ title, robots: { index: false, follow: true } });
