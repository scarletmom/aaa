'use client';

import { useState } from 'react';
import { useHoldAds } from '@/lib/ads';
import type { Account } from '@/lib/auth';
import { saveSession } from '@/lib/session';
import Modal from '../ui/Modal';
import AuthPanel, { type AuthMode } from './AuthPanel';

interface AuthDialogProps {
  open: boolean;
  onClose: () => void;
  /** Called after the visitor signed in, once the dialog has closed. */
  onSignedIn?: () => void;
  initialMode?: AuthMode;
  /** Shown above the form, e.g. why the visitor was signed out. */
  notice?: string;
}

export default function AuthDialog({ open, onClose, onSignedIn, initialMode, notice }: AuthDialogProps) {
  // A new key is the only login, so only its confirm button may close the dialog.
  const [keyShown, setKeyShown] = useState(false);
  useHoldAds(open);

  const close = () => {
    setKeyShown(false);
    onClose();
  };

  const signedIn = (account: Account) => {
    close();
    saveSession(account);
    onSignedIn?.();
  };

  return (
    <Modal open={open} onClose={close} dismissible={!keyShown} labelledBy="auth-title">
      <AuthPanel onSignedIn={signedIn} onKeyShown={() => setKeyShown(true)} initialMode={initialMode} notice={notice} />
    </Modal>
  );
}
