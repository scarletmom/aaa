import { useEffect, useState } from 'react';

const COPIED_MS = 1800;

/** Copies a link, or shows it to copy by hand where the browser refuses. `copied` is true for a moment afterwards. */
export function useCopyLink() {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      window.prompt('Copy this link:', url);
    }
  };

  return { copied, copy };
}
