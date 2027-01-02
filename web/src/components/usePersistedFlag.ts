import { useCallback, useEffect, useState } from "react";
import { safeGetItem, safeSetItem } from "../lib/safeStorage";

// By key: two lists can hold one flag, such as a phone's drawer and the sidebar that CSS hides behind it.
const changes = new EventTarget();

/** A boolean persisted as "true"/"false"; a missing or other value reads as `fallback`. */
export function usePersistedFlag(key: string, fallback: boolean) {
  const [value, setValue] = useState(() => {
    const raw = safeGetItem(key);
    return raw === "true" ? true : raw === "false" ? false : fallback;
  });
  useEffect(() => {
    const follow = (event: Event) => setValue((event as CustomEvent<boolean>).detail);
    changes.addEventListener(key, follow);
    return () => changes.removeEventListener(key, follow);
  }, [key]);
  const toggle = useCallback(() => {
    safeSetItem(key, String(!value));
    changes.dispatchEvent(new CustomEvent(key, { detail: !value }));
  }, [key, value]);
  return [value, toggle] as const;
}
