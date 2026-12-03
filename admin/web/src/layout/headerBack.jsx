import { createContext, forwardRef, useContext, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { ArrowLeft, Plus } from "lucide-react";
import { usePhone } from "../lib/useMediaQuery.js";

const PageHeaderContext = createContext({ setPage: () => {}, actionsSlot: null });

export const PageHeaderProvider = PageHeaderContext.Provider;

/**
 * Puts this page's title in the phone header, with Back before it when `back` is given.
 * `back` is `{ to }` to go to another page, or `{ onClick, disabled }` for a step inside this one.
 */
export function usePageHeader({ title, back }) {
  const { setPage } = useContext(PageHeaderContext);
  const latest = useRef(back);
  latest.current = back;
  const key = [title, back?.to, Boolean(back?.onClick), Boolean(back?.disabled), Boolean(back)].join("|");

  useEffect(() => {
    const onClick = back?.onClick && (() => latest.current?.onClick?.());
    setPage({ title, back: back && { to: back.to, disabled: back.disabled, onClick } });
    return () => setPage(null);
  }, [key]);
}

/** On phones, moves its children (a page's ⋯ menu and the like) into the header's right side. */
export function HeaderActions({ children }) {
  const { actionsSlot } = useContext(PageHeaderContext);
  const phone = usePhone();
  if (phone && actionsSlot) return createPortal(children, actionsSlot);
  return children;
}

/** The phone header's bare + for adding things; works as a menu trigger too. */
export const HeaderPlus = forwardRef(function HeaderPlus({ label, ...rest }, ref) {
  return (
    <button ref={ref} type="button" className="header-plus" aria-label={label} {...rest}>
      <Plus size={26} strokeWidth={1.75} />
    </button>
  );
});

/** A details page's title and way back to its list: in the header on phones, at the top of the page elsewhere. */
export function DetailsBack({ to, label, title }) {
  usePageHeader({ title, back: { to } });
  return (
    <Link to={to} className="details-back page-back">
      <ArrowLeft size={16} strokeWidth={1.75} />
      {label}
    </Link>
  );
}
