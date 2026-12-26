import { cn } from '@/lib/cn';
import { initials } from '@/lib/format';

export default function AvatarInitials({ name, className }: { name: string; className?: string }) {
  return <span aria-hidden="true" className={cn('grid flex-none place-items-center rounded-full bg-fg font-semibold text-bg', className)}>{initials(name)}</span>;
}
