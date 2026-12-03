import { useEffect, useState } from "react";

// Below this width the studio switches to its phone layout: tab bar, bigger fields, native pickers.
export const PHONE_QUERY = "(max-width: 899px)";

export function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const onChange = () => setMatches(list.matches);
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

export const usePhone = () => useMediaQuery(PHONE_QUERY);
