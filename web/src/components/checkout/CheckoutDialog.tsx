'use client';

import { useState } from 'react';
import { useHoldAds } from '@/lib/ads';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { type Checkout, defaultPlanId, startProCheckout, useProPlans } from '@/lib/pro';
import { proPlan } from '@/lib/roles';
import { getSession, useSession } from '@/lib/session';
import { BackIcon, CheckIcon } from '../ui/Icons';
import Modal from '../ui/Modal';
import { iconButton, primaryButton } from '../ui/styles';
import CheckoutFrame from './CheckoutFrame';
import PaymentResult, { type PaymentPhase } from './PaymentResult';
import ProPlanPicker, { proPricing } from './ProPlanPicker';

type Step = 'plans' | 'pay' | 'result';

/** Buying Pro without leaving the page: pick a plan, pay in Dodo's form, see how it went. */
export default function CheckoutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const session = useSession();
  const extending = Boolean(session && proPlan(session) === 'timed');
  const { plans, error: plansError, retry } = useProPlans();
  const [pickedId, setPlanId] = useState('');
  const planId = pickedId || defaultPlanId(plans);
  const plan = plans?.find((item) => item.id === planId);
  const [step, setStep] = useState<Step>('plans');
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [phase, setPhase] = useState<PaymentPhase>('waiting');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useHoldAds(open);

  const backToPlans = () => {
    setStep('plans');
    setCheckout(null);
    setPhase('waiting');
    setError('');
  };

  const close = () => {
    if (busy) return;
    // Ad scripts that ran before the upgrade keep going until the page reloads.
    if (step === 'result' && phase === 'done') window.location.reload();
    backToPlans();
    onClose();
  };

  const start = async () => {
    const token = getSession()?.token;
    if (!plan || !token) return;
    setBusy(true);
    setError('');
    try {
      setCheckout(await startProCheckout(plan.id, token));
      setStep('pay');
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : 'The payment couldn’t be started. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={close} dismissible={step !== 'result' || phase !== 'waiting'} labelledBy={step === 'result' ? 'payment-title' : 'checkout-title'}>
      {step === 'plans' && (
        <>
          <h2 id="checkout-title" className="title pr-10 text-[28px]">{extending ? 'Extend Pro' : proPricing.title}</h2>
          <p className="mt-2 text-[16px] text-fg-2">{extending ? 'New time is added to what you have left.' : proPricing.intro}</p>
          <ul className="mt-5 grid gap-2.5 text-[15.5px]">
            {proPricing.perks.map((perk) => <li key={perk} className="flex items-center gap-2.5"><CheckIcon size={18} strokeWidth={2.6} className="flex-none text-up" />{perk}</li>)}
          </ul>
          <div className="mt-6">
            <ProPlanPicker
              plans={plans}
              error={plansError}
              onRetry={retry}
              name="pro-plan"
              value={planId}
              onChange={(id) => {
                setPlanId(id);
                setError('');
              }}
            />
          </div>
          <button type="button" onClick={start} disabled={!plan || busy} className={cn(primaryButton, 'mt-5 w-full')}>
            {busy ? 'One moment…' : plan ? `Pay ${plan.price}` : 'Choose a plan'}
          </button>
          <p role="status" className={cn('mt-3 min-h-[1.4em] text-center text-[13.5px]', error ? 'text-danger' : 'text-muted')}>
            {error || 'Secure payment by Dodo Payments'}
          </p>
        </>
      )}
      {step === 'pay' && checkout && (
        <>
          <div className="-mt-3 mb-4 -ml-2 flex items-center gap-1 pr-10">
            <button type="button" onClick={backToPlans} aria-label="Back to plans" className={iconButton}><BackIcon /></button>
            <h2 id="checkout-title" className="title text-[20px]">{plan?.name}, {plan?.price}</h2>
          </div>
          <CheckoutFrame checkout={checkout} onFinished={() => setStep('result')} />
        </>
      )}
      {step === 'result' && checkout && (
        <PaymentResult
          checkoutRef={checkout.ref}
          onPhase={setPhase}
          onClose={close}
          retry={<button type="button" onClick={backToPlans} className={cn(primaryButton, 'mt-6 w-full')}>Try again</button>}
        />
      )}
    </Modal>
  );
}
