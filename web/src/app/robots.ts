import type { MetadataRoute } from 'next';
import { absoluteUrl } from '@/lib/site';

export const dynamic = 'force-static';

// Private pages aren't blocked here: a crawler has to read them to see their noindex.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: '/', disallow: '/data/' }, sitemap: absoluteUrl('/sitemap.xml') };
}
