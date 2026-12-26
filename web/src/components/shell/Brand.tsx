import Link from 'next/link';
import { cn } from '@/lib/cn';
import { site } from '@/lib/site';
import BrandMark from '../ui/BrandMark';

/** Sized in em so the name always spans the mark from below its dot to its foot. */
export default function Brand({ className, nameClass }: { className?: string; nameClass?: string }) {
  return (
    <Link href="/" aria-label={site.name} className={cn('flex flex-none items-center gap-[0.4em] text-[22px] md:text-[24px]', className)}>
      <BrandMark className="h-[1.28em]" />
      <span className={cn('title relative top-[0.09em]', nameClass)}>{site.name}</span>
    </Link>
  );
}
