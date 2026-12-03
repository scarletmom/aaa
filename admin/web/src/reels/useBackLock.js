import { useEffect } from "react";

// Holds the page's Back button while this step is busy, and lets go when the step closes.
export function useBackLock(lockBack, locked) {
  useEffect(() => {
    lockBack(locked);
    return () => lockBack(false);
  }, [locked]);
}
