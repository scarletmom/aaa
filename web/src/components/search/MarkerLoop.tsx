import { cn } from '@/lib/cn';

interface MarkerLoopProps {
  width: number;
  height: number;
  searching?: boolean;
  className?: string;
}

/** The grease-pencil loop an editor draws around a chosen frame. */
export default function MarkerLoop({ width: w, height: h, searching, className }: MarkerLoopProps) {
  const point = (x: number, y: number) => `${(x * w).toFixed(1)} ${(y * h).toFixed(1)}`;
  const path = [
    `M${point(0.7, 0.045)}`,
    `C${point(0.45, 0.01)} ${point(0.14, 0.02)} ${point(0.06, 0.08)}`,
    `C${point(0, 0.16)} ${point(0.015, 0.7)} ${point(0.04, 0.87)}`,
    `C${point(0.07, 0.99)} ${point(0.4, 0.98)} ${point(0.66, 0.97)}`,
    `C${point(0.9, 0.96)} ${point(0.965, 0.95)} ${point(0.97, 0.8)}`,
    `C${point(0.985, 0.55)} ${point(0.98, 0.2)} ${point(0.945, 0.1)}`,
    `C${point(0.91, 0.02)} ${point(0.6, 0.03)} ${point(0.38, 0.07)}`,
  ].join('');
  return (
    <svg
      aria-hidden="true"
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      data-searching={searching || undefined}
      className={cn('ws-loop pointer-events-none overflow-visible', className)}
    >
      <path d={path} pathLength={1} fill="none" stroke="var(--marker)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
