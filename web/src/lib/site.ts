import siteJson from '@/data/site.json';
import type { LinkGateSettings } from './types';

interface SiteConfig {
  name: string;
  /** The site's public address, for canonical links and the sitemap. */
  url: string;
  /** Where people ask for something to be removed. */
  contactEmail: string;
  tagline: string;
  description: string;
  linkGate: LinkGateSettings;
}

export const site: SiteConfig = siteJson;

export const absoluteUrl = (path: string) => new URL(path, site.url).href;
