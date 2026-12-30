import { useSyncExternalStore } from "react";

const never = () => () => {};

/**
 * False until the page's JavaScript is running. Forms keep their submit button disabled until
 * then: submitted earlier, the browser would send the fields itself and put them in the URL.
 */
export function useReady(): boolean {
  return useSyncExternalStore(never, () => true, () => false);
}
