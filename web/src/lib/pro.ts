'use client';

import { useCallback, useEffect, useState } from 'react';
import { ApiError, apiRequest } from './api';
import type { ProPlan } from './subscription';

let loadedPlans: ProPlan[] | null = null;
let plansRequest: Promise<ProPlan[]> | null = null;

/** The Pro plans from the server, fetched once per page load (a failed fetch is tried again next time). */
function loadProPlans(): Promise<ProPlan[]> {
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

export interface Checkout {
  /** Dodo's payment page, shown inside ours with their SDK. */
  url: string;
  /** Our own id for it, to ask the server how it went. */
  ref: string;
  mode: 'test' | 'live';
}

export const startProCheckout = (plan: string, token: string) =>
  apiRequest<Checkout>('/api/pro/checkout', { method: 'POST', body: { plan }, token });

export type ProPaymentStatus = 'paid' | 'pending' | 'unpaid' | 'failed';

/** Has the server ask Dodo how the checkout `ref` went; "paid" means the account is Pro now. */
export async function confirmProPayment(ref: string, token: string): Promise<ProPaymentStatus> {
  const { status } = await apiRequest<{ status: ProPaymentStatus }>('/api/pro/confirm', { method: 'POST', body: { ref }, token });
  return status;
}

export interface Payment {
  id: string;
  plan: string;
  amount: string;
  /** Days of Pro it added; null for a lifetime. */
  days: number | null;
  paidAt: string;
}

export const fetchPayments = async (token: string) => (await apiRequest<{ payments: Payment[] }>('/api/account/payments', { token })).payments;
