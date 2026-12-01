'use client';

import { useCallback, useEffect, useState } from 'react';
import { leaveSite } from './ads';
import { ApiError, apiRequest } from './api';
import type { ProPlan } from './subscription';

let loadedPlans: ProPlan[] | null = null;
let plansRequest: Promise<ProPlan[]> | null = null;

/** The Member Pro plans from the server, fetched once per page load (a failed fetch is tried again next time). */
export function loadProPlans(): Promise<ProPlan[]> {
  plansRequest ??= apiRequest<{ plans: ProPlan[] }>('/api/pro/plans').then(
    ({ plans }) => (loadedPlans = plans),
    (failure) => {
      plansRequest = null;
      throw failure;
    },
  );
  return plansRequest;
}

/** `plans` is null while loading; `retry` fetches again after an error. */
export function useProPlans() {
  const [plans, setPlans] = useState(loadedPlans);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (plans) return;
    let live = true;
    loadProPlans().then(
      (loaded) => live && setPlans(loaded),
      (failure) => live && setError(failure instanceof ApiError ? failure.message : 'The plans couldn’t be loaded.'),
    );
    return () => {
      live = false;
    };
  }, [plans, attempt]);

  const retry = useCallback(() => {
    setError('');
    setAttempt((count) => count + 1);
  }, []);

  return { plans, error, retry };
}

/** The highlighted plan, or the first. */
export const defaultPlanId = (plans: ProPlan[] | null) => (plans?.find((plan) => plan.featured) ?? plans?.[0])?.id ?? '';

/** Opens Dodo's checkout for a Member Pro plan (an id from pricing.json); it brings the buyer back to /videos/?pro=pending. */
export async function startProCheckout(plan: string, token: string): Promise<void> {
  const { url } = await apiRequest<{ url: string }>('/api/pro/checkout', { method: 'POST', body: { plan }, token });
  leaveSite(url);
}

// The Pro plan a Member picked before the videos site's captcha, for this tab, so checkout opens for it on the way back.
const CHOSEN_PLAN_KEY = 'quillwood-pro-plan';

export function rememberProPlan(plan: string) {
  try {
    sessionStorage.setItem(CHOSEN_PLAN_KEY, plan);
  } catch { /* storage blocked: the plans open instead */ }
}

/** The remembered plan, read once. */
export function takeProPlan(): string {
  try {
    const plan = sessionStorage.getItem(CHOSEN_PLAN_KEY) || '';
    sessionStorage.removeItem(CHOSEN_PLAN_KEY);
    return plan;
  } catch {
    return '';
  }
}

export type ProPaymentStatus = 'paid' | 'pending' | 'unpaid' | 'failed';

/** Has the server ask Dodo how the checkout `ref` went; "paid" means the account is Pro now. */
export async function confirmProPayment(ref: string, token: string): Promise<ProPaymentStatus> {
  const { status } = await apiRequest<{ status: ProPaymentStatus }>('/api/pro/confirm', { method: 'POST', body: { ref }, token });
  return status;
}
