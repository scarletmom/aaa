'use client';

import { useSearchUsage } from '@/lib/searchUsage';

const timeFormat = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit' });
export const resetTime = (iso: string | null) => (iso ? timeFormat.format(new Date(iso)) : '');

/** How many of today's searches are left, under the search box. */
export default function UsageNote() {
  const usage = useSearchUsage();
  // Holds its line while loading, so the page doesn't jump.
  if (!usage) return <p className="mt-3 h-6" />;
  if (usage.unlimited) return <p className="mt-3 h-6 text-[15px] text-muted">Unlimited searches with Pro</p>;
  const { limit, used, remaining } = usage;
  return (
    <p className="mt-3 flex h-6 items-center gap-2.5 text-[15px] text-muted">
      <span aria-hidden="true" className="flex gap-1">
        {Array.from({ length: limit ?? 0 }, (_, index) => (
          <span key={index} className={`h-3.5 w-1.5 rounded-full ${index < (limit ?? 0) - used ? 'bg-marker' : 'bg-line'}`} />
        ))}
      </span>
      {remaining} of {limit} free searches left today
    </p>
  );
}
