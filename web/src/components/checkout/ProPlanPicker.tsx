'use client';

import pricingJson from '@/data/pricing.json';
import { cn } from '@/lib/cn';
import type { Pricing, ProPlan } from '@/lib/subscription';

export const proPricing: Pricing = pricingJson;

/** While the plans load, or the message and a retry button if they couldn't. */
function PlansFallback({ error, onRetry, rows = 3, className }: { error: string; onRetry: () => void; rows?: number; className?: string }) {
  if (error) {
    return (
      <div role="alert" className="grid justify-items-center gap-2 rounded-2xl bg-bg px-4 py-5 text-center text-[14px] text-fg-2">
        {error}
        <button type="button" onClick={onRetry} className="font-semibold text-fg underline underline-offset-2">
          Try again
        </button>
      </div>
    );
  }
  return (
    <div aria-busy="true" aria-label="Loading plans" className={cn('grid gap-2.5', className)}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="h-[68px] animate-pulse rounded-2xl bg-surface-2" />
      ))}
    </div>
  );
}

interface ProPlanPickerProps {
  /** null while loading. */
  plans: ProPlan[] | null;
  error: string;
  onRetry: () => void;
  value: string;
  onChange: (planId: string) => void;
  /** Radio group name; each dialog needs its own. */
  name: string;
}

/** The Pro plans as one radio group. */
export default function ProPlanPicker({ plans, error, onRetry, value, onChange, name }: ProPlanPickerProps) {
  if (!plans) return <PlansFallback error={error} onRetry={onRetry} />;
  return (
    <fieldset className="grid gap-2.5">
      <legend className="sr-only">Choose a plan</legend>
      {plans.map((item) => (
        <label
          key={item.id}
          className={cn(
            'relative flex cursor-pointer items-center gap-3 rounded-2xl border-2 border-transparent bg-bg px-4 py-3 transition-colors',
            'has-checked:border-marker has-focus-visible:outline-2 has-focus-visible:outline-focus',
          )}
        >
          <input
            type="radio"
            name={name}
            value={item.id}
            checked={value === item.id}
            onChange={() => onChange(item.id)}
            className="peer sr-only"
          />
          <span
            aria-hidden="true"
            className="grid size-5 flex-none place-items-center rounded-full border-2 border-line peer-checked:border-marker peer-checked:[&>span]:block"
          >
            <span className="hidden size-2.5 rounded-full bg-marker" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex items-center gap-2 text-[15.5px] font-semibold">
              {item.name}
              {item.badge && <span className="rounded-full bg-marker px-2 py-px text-[11.5px] font-bold text-marker-ink">{item.badge}</span>}
            </span>
            <span className="text-[13px] text-muted">{item.period}</span>
          </span>
          <span className="flex flex-none flex-col items-end leading-tight">
            {item.originalPrice && <s className="text-[13px] font-semibold text-muted tabular-nums" aria-label={`was ${item.originalPrice}`}>{item.originalPrice}</s>}
            <span className="text-[20px] font-bold tabular-nums">{item.price}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
