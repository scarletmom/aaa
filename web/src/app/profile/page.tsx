import ProfilePage from '@/components/profile/ProfilePage';
import { privatePage } from '@/lib/seo';

export const metadata = privatePage('Profile');

export default function Page() {
  return (
    <div className="page pt-4 pb-8 md:pt-12 md:pb-16">
      <div className="mx-auto max-w-[760px]"><ProfilePage /></div>
    </div>
  );
}
