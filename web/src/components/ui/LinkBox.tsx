'use client';

import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { keepsTap } from '@/lib/ads';
import { cn } from '@/lib/cn';
import { CloseIcon, PasteIcon } from './Icons';
import { iconButton, inputBox, inputText, primaryButton, quietButton } from './styles';

interface LinkBoxProps {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  /** Gets what's in the box, or what was just pasted with the Paste button. */
  onSubmit: (value: string) => void;
  /** The submit button's content. */
  action: ReactNode;
  busy?: boolean;
  error?: string;
}

/** A box for a link with Paste and Clear, and its button beside it (below it on phones). */
export default function LinkBox({ id, label, placeholder, value, onChange, onSubmit, action, busy = false, error = '' }: LinkBoxProps) {
  const [canPaste, setCanPaste] = useState(false);
  const [refused, setRefused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const message = refused ? 'Couldn’t read your clipboard. Press and hold the box, then choose Paste.' : error;

  useEffect(() => setCanPaste(Boolean(navigator.clipboard?.readText)), []);
  useEffect(() => { if (error) input.current?.focus({ preventScroll: true }); }, [error]);

  const change = (next: string) => {
    setRefused(false);
    onChange(next);
  };

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      change(text);
      onSubmit(text);
    } catch {
      setRefused(true);
      input.current?.focus();
    }
  };

  return (
    <form
      noValidate
      aria-busy={busy}
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (!busy) onSubmit(value);
      }}
    >
      <label htmlFor={id} className="mb-2 block text-[15px] font-semibold">{label}</label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className={cn(inputBox, 'sm:flex-1')}>
          <input
            id={id}
            ref={input}
            type="url"
            inputMode="url"
            value={value}
            onChange={(event) => change(event.target.value)}
            placeholder={placeholder}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="go"
            readOnly={busy}
            aria-invalid={Boolean(message)}
            aria-describedby={`${id}-message`}
            className={inputText}
          />
          {value && !busy && (
            <button
              type="button"
              aria-label="Clear link"
              onClick={() => {
                change('');
                input.current?.focus();
              }}
              className={iconButton}
            >
              <CloseIcon />
            </button>
          )}
          {!value && canPaste && <button type="button" {...keepsTap} onClick={paste} className={quietButton}><PasteIcon />Paste</button>}
        </div>
        <button type="submit" disabled={busy} className={primaryButton}>{action}</button>
      </div>
      <p id={`${id}-message`} role="alert" className="mt-2.5 text-[15px] font-medium text-danger empty:hidden">{message}</p>
    </form>
  );
}
