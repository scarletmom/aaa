'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { keepsTap } from '@/lib/ads';
import { changeAccountNumber, fetchAccountNumber, logOut } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { formatStaticDate, historyTabUrl, profileUrl, signInUrl } from '@/lib/format';
import { fetchPayments, type Payment } from '@/lib/pro';
import { proPlan } from '@/lib/roles';
import { useSearchUsage } from '@/lib/searchUsage';
import { getSession, saveSession, type Session, useHydrated, useSession } from '@/lib/session';
import { errorMessage } from '../auth/AuthPanel';
import SecurityDialog from '../auth/SecurityDialog';
import { useUpgrade } from '../checkout/UpgradeProvider';
import { resetTime } from '../search/UsageNote';
import AvatarInitials from '../ui/AvatarInitials';
import { CheckIcon, CopyIcon, CrownIcon, EyeIcon, EyeOffIcon, HistoryIcon, KeyIcon, LogOutIcon, ReceiptIcon } from '../ui/Icons';
import { card, iconButton, proButton, quietButton, sectionTitle } from '../ui/styles';
import { LinkRow, menuClass, MoreRows, rowClass } from './MenuRows';

function PlanCard({ session }: { session: Session }) {
  const upgrade = useUpgrade();
  const plan = proPlan(session);
  const text = plan === 'lifetime' ? 'Yours for good.' : plan === 'timed' && session.proUntil ? `Until ${formatStaticDate(session.proUntil)}.` : 'Videos with ads, and five searches a day.';
  return (
    <section aria-labelledby="plan-title" className={cn(card, 'flex flex-col p-5 sm:p-6')}>
      <h2 id="plan-title" className="flex items-center gap-2 text-[15px] font-medium text-muted">Your plan</h2>
      <p className="title mt-1.5 flex items-center gap-2.5 text-[28px]">{plan ? 'Pro' : 'Free'}{plan && <CrownIcon size={22} className="fill-marker text-marker-ink dark:text-marker" />}</p>
      <p className="mt-1.5 mb-5 text-[15px] text-fg-2">{text}</p>
      {plan !== 'lifetime' && <button type="button" onClick={upgrade} className={cn(proButton, 'mt-auto w-full')}>{plan ? 'Add more time' : 'Get Pro'}</button>}
    </section>
  );
}

function SearchesCard() {
  const usage = useSearchUsage();
  const left = !usage ? '…' : usage.unlimited ? 'Unlimited' : `${usage.remaining} of ${usage.limit}`;
  return (
    <section aria-labelledby="searches-title" className={cn(card, 'flex flex-col p-5 sm:p-6')}>
      <h2 id="searches-title" className="text-[15px] font-medium text-muted">Searches left today</h2>
      <p className="title mt-1.5 text-[28px] tabular-nums">{left}</p>
      <p className="mt-1.5 mb-5 text-[15px] text-fg-2">
        {usage?.unlimited ? 'Pro has no daily limit.' : usage ? `Video and photo searches. Resets at ${resetTime(usage.resetsAt)}.` : 'Video and photo searches.'}
      </p>
      <Link href="/" className={cn(quietButton, 'mt-auto w-full')}>Search now</Link>
    </section>
  );
}

type NumberState = 'hidden' | 'loading' | 'shown' | 'missing';

/** The login. It's fetched only when asked for, so it isn't in the page until then. */
function AccountNumberCard({ session }: { session: Session }) {
  const [state, setState] = useState<NumberState>('hidden');
  const [accountNumber, setAccountNumber] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [changing, setChanging] = useState(false);
  const open = state === 'shown' || state === 'missing';
  const label = open ? 'Hide account number' : 'Show account number';

  const hide = () => {
    setState('hidden');
    setAccountNumber('');
    setCopied(false);
  };

  const run = async (work: () => Promise<string | null>) => {
    const before = state;
    setState('loading');
    setError('');
    try {
      const found = await work();
      setAccountNumber(found ?? '');
      setState(found ? 'shown' : 'missing');
    } catch (failure) {
      setError(errorMessage(failure));
      setState(before);
    }
  };

  const getNewNumber = () => run(async () => {
    const registered = await changeAccountNumber(session);
    if (getSession()?.id === session.id) saveSession(registered.account);
    return registered.accountNumber;
  });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(accountNumber);
      setCopied(true);
    } catch {
      // Clipboard blocked; the number stays visible and selectable.
    }
  };

  return (
    <section aria-labelledby="number-title" className={cn(card, 'p-5 sm:p-6')}>
      <h2 id="number-title" className={sectionTitle}>Account number</h2>
      <p className="mt-1 text-[15px] text-fg-2">Your login. It works like a password, so keep it to yourself.</p>
      <div className="mt-4 flex min-h-14 items-center rounded-2xl bg-bg py-1.5 pr-1.5 pl-4">
        <KeyIcon className="mr-3 flex-none text-muted" />
        <span role="status" className="min-w-0 flex-1 font-mono text-[15px] tracking-[0.06em]">
          {state === 'shown' ? <span className="select-all">{accountNumber}</span> : (
            <>
              <span aria-hidden="true">••••-••••-••••-••••</span>
              <span className="sr-only">{state === 'loading' ? 'Loading your account number' : 'Hidden account number'}</span>
            </>
          )}
        </span>
        <button
          type="button"
          onClick={() => (open ? hide() : run(() => fetchAccountNumber(session)))}
          disabled={state === 'loading'}
          aria-label={label}
          title={label}
          className={cn(iconButton, 'disabled:opacity-50')}
        >
          {open ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      </div>
      {error && <p role="alert" className="mt-3 text-[15px] text-danger">{error}</p>}
      {state === 'missing' && (
        <div role="status" className="mt-3 text-[15px] text-fg-2">
          <p>Your account is from before we saved numbers, so we don’t have yours yet. Sign in with it once and it will show here.</p>
          <p className="mt-2">Lost it? Get a new one now. The old number stops working and your other devices are signed out. Pro and everything else stays.</p>
        </div>
      )}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        {state === 'shown' && (
          <button type="button" {...keepsTap} onClick={copy} className={quietButton}>
            {copied ? <CheckIcon /> : <CopyIcon />}{copied ? 'Copied' : 'Copy number'}
          </button>
        )}
        {state === 'missing' && <button type="button" onClick={getNewNumber} className={proButton}>Get a new number</button>}
        <button type="button" onClick={() => setChanging(true)} className={quietButton}>Change number or sign out devices</button>
      </div>
      <SecurityDialog session={session} open={changing} onClose={() => { setChanging(false); hide(); }} />
    </section>
  );
}

function Payments({ accountId }: { accountId: string }) {
  const [payments, setPayments] = useState<Payment[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetchPayments(getSession()?.token ?? '').then((list) => { if (!cancelled) setPayments(list); }, () => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [accountId]);

  let content: ReactNode;
  if (failed) content = <p className="text-[15px] text-fg-2">Your payments couldn’t be loaded. Reload the page to try again.</p>;
  else if (!payments) content = <div className="h-6 w-1/2 animate-pulse rounded-lg bg-surface-2" />;
  else if (!payments.length) content = <p className="text-[15px] text-fg-2">Nothing bought yet.</p>;
  else {
    content = (
      <ul className="-my-3 divide-y divide-line">
        {payments.map((payment) => (
          <li key={payment.id} className="flex items-center gap-3.5 py-3">
            <ReceiptIcon className="flex-none text-muted" />
            <span className="min-w-0 flex-1">
              <span className="block text-[16px] font-medium">Pro, {payment.plan.toLowerCase()}</span>
              <span className="block text-[14px] text-muted">{formatStaticDate(payment.paidAt)}</span>
            </span>
            <span className="text-[16px] font-semibold tabular-nums">{payment.amount}</span>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <section aria-labelledby="payments-title" className={cn(card, 'p-5 sm:p-6')}>
      <h2 id="payments-title" className={cn(sectionTitle, 'mb-3')}>Payments</h2>
      {content}
    </section>
  );
}

export default function ProfilePage() {
  const router = useRouter();
  const hydrated = useHydrated();
  const session = useSession();
  const signedOut = hydrated && !session;

  useEffect(() => {
    if (signedOut) router.replace(signInUrl(profileUrl));
  }, [signedOut, router]);

  if (!session) return <div aria-busy="true" className="min-h-[60svh]" />;

  return (
    <div className="grid gap-4 sm:gap-5">
      <header className="flex items-center gap-4 pb-2">
        <AvatarInitials name={session.name} className="size-16 text-[22px]" />
        <h1 className="title min-w-0 text-[clamp(26px,7vw,38px)] [overflow-wrap:anywhere]">{session.name}</h1>
      </header>
      <div className="grid gap-4 sm:grid-cols-2 sm:gap-5">
        <PlanCard session={session} />
        <SearchesCard />
      </div>
      <AccountNumberCard key={session.id} session={session} />
      <Payments accountId={`${session.id}:${session.role}:${session.proUntil}`} />
      <div className={menuClass}>
        <LinkRow href={historyTabUrl} label="Watch history" Icon={HistoryIcon} />
        <MoreRows />
        <button type="button" onClick={logOut} className={rowClass}><LogOutIcon className="flex-none text-muted" />Log out</button>
      </div>
    </div>
  );
}
