import { quietButton } from '../ui/styles';

interface PagerProps {
  page: number;
  pages: number;
  onPage: (page: number) => void;
  /** Another page is loading, so turning again waits. */
  busy?: boolean;
}

export default function Pager({ page, pages, onPage, busy = false }: PagerProps) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pages" className="flex items-center justify-center gap-3 pb-12">
      <button type="button" onClick={() => onPage(page - 1)} disabled={busy || page <= 1} className={quietButton}>
        Previous
      </button>
      <span className="text-[15px] text-muted tabular-nums">Page {page} of {pages}</span>
      <button type="button" onClick={() => onPage(page + 1)} disabled={busy || page >= pages} className={quietButton}>
        Next
      </button>
    </nav>
  );
}
