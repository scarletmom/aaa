'use client';

import { useState } from 'react';
import { leaveSite } from '@/lib/ads';
import { ApiError } from '@/lib/api';
import { requestUpgradeLink } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { rememberProPlan, startProCheckout, useProPlans } from '@/lib/pro';
import { proPlan } from '@/lib/roles';
import { getSession, useSession } from '@/lib/session';
import AuthDialog from '../auth/AuthDialog';
import { CheckIcon } from '../ui/Icons';
import { PlansFallback, proPricing } from '../videos/ProPlanPicker';

const solidButton =
  'inline-flex h-11 w-full items-center justify-center rounded-full bg-amber-400 px-5 text-[14.5px] font-semibold text-black transition-colors hover:bg-amber-300 disabled:opacity-50';
const outlineButton =
  'inline-flex h-11 w-full items-center justify-center rounded-full border border-line px-5 text-[14.5px] font-semibold transition-colors hover:border-fg disabled:opacity-50';

/**
 * The Member Pro plans, bought the same way as from the videos page. A Member first passes the videos site's
 * captcha (checkout then opens for the plan picked here); Lite and timed Pro go straight to checkout.
 */
export default function SubscribePlans({ siteName }: { siteName: string }) {
  const session = useSession();
  const { plans, error: plansError, retry } = useProPlans();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [signIn, setSignIn] = useState(false);
  const hasLifetime = session ? proPlan(session) === 'lifetime' : false;

  const buy = async (planId: string) => {
    const account = getSession();
    if (!account) {
      setSignIn(true);
      return;
    }
    setBusy(planId);
    setError('');
    try {
      if (account.role === 'member') {
        const url = await requestUpgradeLink(account, 'pro');
        rememberProPlan(planId);
        leaveSite(url);
      } else {
        await startProCheckout(planId, account.token);
      }
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : 'The payment page couldn’t be opened. Please try again.');
      setBusy('');
    }
  };

  let note = 'Secure payment by Dodo Payments. One-time charge, no auto-renewal.';
  if (hasLifetime) note = 'You already have Pro for good. Thank you!';
  else if (!session) note = 'Log in or create a free account first, then pick a plan.';

  return (
    <section aria-labelledby="subscribe-title" className="mx-auto max-w-[960px] py-6 sm:py-10">
      <header className="text-center">
        <p className="text-[12px] font-bold tracking-[0.08em] text-accent uppercase">{proPricing.kicker}</p>
        <h1 id="subscribe-title" className="mt-2 font-display text-[clamp(32px,5vw,48px)] leading-[1.08]">{proPricing.title}</h1>
        <p className="mx-auto mt-3 max-w-[520px] font-serif text-[18px] text-fg-2">
          {siteName}. {proPricing.intro}
        </p>
      </header>

      <ul className="mt-7 flex flex-wrap justify-center gap-3">
        {proPricing.perks.map((perk) => (
          <li key={perk} className="flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-[15px] font-semibold">
            <CheckIcon size={17} className="flex-none text-up" />
            {perk}
          </li>
        ))}
      </ul>

      {!plans && (
        <div className="mx-auto mt-10 max-w-[520px]">
          <PlansFallback error={plansError} onRetry={retry} />
        </div>
      )}
      <ol className="mt-10 grid gap-4 empty:hidden md:grid-cols-3">
        {plans?.map((plan) => {
          const featured = Boolean(plan.featured);
          return (
            <li
              key={plan.id}
              className={cn(
                'relative flex flex-col border bg-bg p-6',
                featured ? 'border-amber-400 shadow-[0_10px_30px_rgba(0,0,0,0.1)]' : 'border-line',
              )}
            >
              {plan.badge && (
                <span className="absolute -top-3 left-6 rounded-full bg-amber-400 px-2.5 py-0.5 text-[11.5px] font-bold text-black">{plan.badge}</span>
              )}
              <h2 className="text-[16px] font-bold">{plan.name}</h2>
              <p className="mt-3 flex items-baseline gap-2.5 font-display text-[42px] leading-none font-bold tabular-nums">
                {plan.price}
                {plan.originalPrice && <s className="text-[18px] font-semibold text-muted" aria-label={`was ${plan.originalPrice}`}>{plan.originalPrice}</s>}
              </p>
              <p className="mt-2 mb-6 text-[14px] text-muted">{plan.period}</p>
              <button
                type="button"
                onClick={() => buy(plan.id)}
                disabled={hasLifetime || Boolean(busy)}
                className={cn('mt-auto', featured ? solidButton : outlineButton)}
              >
                {busy === plan.id ? 'Opening secure checkout…' : plan.cta}
              </button>
            </li>
          );
        })}
      </ol>

      <p role="status" className={cn('mt-6 text-center text-[13.5px]', error ? 'text-accent' : 'text-muted')}>
        {error || note}
      </p>
      <AuthDialog open={signIn} onClose={() => setSignIn(false)} />
    </section>
  );
}
