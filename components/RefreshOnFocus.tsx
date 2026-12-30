"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Shows what others added while this tab or app was in the background. With `seconds`, also
 * looks for changes that often while it is open.
 */
export function RefreshOnFocus({ seconds }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const onChange = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("visibilitychange", onChange);
    const timer = seconds ? setInterval(onChange, seconds * 1000) : undefined;
    return () => {
      document.removeEventListener("visibilitychange", onChange);
      clearInterval(timer);
    };
  }, [router, seconds]);
  return null;
}
