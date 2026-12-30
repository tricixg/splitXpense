"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Shows what others added while this tab or app was in the background. */
export function RefreshOnFocus() {
  const router = useRouter();
  useEffect(() => {
    const onChange = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, [router]);
  return null;
}
