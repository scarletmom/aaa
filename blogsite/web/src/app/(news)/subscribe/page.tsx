import type { Metadata } from 'next';
import SubscribePlans from '@/components/subscribe/SubscribePlans';
import { getSiteData } from '@/lib/data';

export const metadata: Metadata = { title: 'Upgrade to Pro' };

export default async function SubscribePage() {
  const { site } = await getSiteData();
  return <SubscribePlans siteName={site.name} />;
}
