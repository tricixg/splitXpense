"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { pollWhileVisible } from "@/lib/poll";

/**
 * Shows what others added while this tab or app was in the background. With `seconds`, also
 * looks for changes that often while it is open.
 */
export function RefreshOnFocus({ seconds }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => pollWhileVisible(() => router.refresh(), seconds), [router, seconds]);
  return null;
}
