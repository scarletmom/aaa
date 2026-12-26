import type { Metadata } from 'next';
import ContentPage from '@/components/shell/ContentPage';
import MissingPage from '@/components/shell/MissingPage';

export const metadata: Metadata = { title: 'Page not found', robots: { index: false } };

export default function NotFound() {
  return <ContentPage><MissingPage /></ContentPage>;
}
