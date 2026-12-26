'use client';

import { createContext, type ReactNode, useCallback, useContext, useState } from 'react';
import { getSession } from '@/lib/session';
import AuthDialog from '../auth/AuthDialog';
import CheckoutDialog from './CheckoutDialog';

const UpgradeContext = createContext<() => void>(() => {});

/** Opens the Pro plans from anywhere; a guest signs in first. */
export const useUpgrade = () => useContext(UpgradeContext);

export default function UpgradeProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<'signIn' | 'checkout' | null>(null);
  const upgrade = useCallback(() => setDialog(getSession() ? 'checkout' : 'signIn'), []);
  const close = () => setDialog(null);

  return (
    <UpgradeContext.Provider value={upgrade}>
      {children}
      <AuthDialog open={dialog === 'signIn'} onClose={close} onSignedIn={() => setDialog('checkout')} initialMode="register" />
      <CheckoutDialog open={dialog === 'checkout'} onClose={close} />
    </UpgradeContext.Provider>
  );
}
