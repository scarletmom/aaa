import { useFeedback } from "../ui/overlays.jsx";

/** Copies a link and says so. */
export function useCopyLink() {
  const { toast } = useFeedback();
  return async (url, done = "Link copied") => {
    try {
      await navigator.clipboard.writeText(url);
      toast(done);
    } catch {
      toast("Couldn't copy the link", "error");
    }
  };
}
