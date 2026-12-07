import { useCallback } from "react";
import { useSearchParams } from "react-router";

/** A param's value when it's one of `allowed`, else `fallback`: hand-edited or stale addresses fall back cleanly. */
export const pickParam = (params, key, allowed, fallback) => (allowed.includes(params.get(key)) ? params.get(key) : fallback);

/**
 * List filters kept in the address, so Back/Forward, reloads and shared links bring them back.
 * Picking a filter adds a history entry; typing (`{ replace: true }`) updates the current one so each
 * keystroke isn't a step back. Any filter change starts the list again at page 1.
 */
export function useUrlFilters() {
  const [params, setParams] = useSearchParams();
  const setFilter = useCallback(
    (key, value, { fallback = "", replace = false } = {}) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (value && value !== fallback) next.set(key, value);
          else next.delete(key);
          if (key !== "page") next.delete("page");
          return next;
        },
        { replace }
      ),
    [setParams]
  );
  return [params, setFilter, setParams];
}
