import { Suspense } from 'react';
import SignInPage from '@/components/auth/SignInPage';
import { privatePage } from '@/lib/seo';

export const metadata = privatePage('Sign in');

export default function Page() {
  return <Suspense fallback={null}><SignInPage /></Suspense>;
}
