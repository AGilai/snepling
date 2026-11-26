import { useCallback, useEffect, useState } from "react";
import { getSession, type PublicSession } from "@/lib/auth.functions";

const EVENT = "sn-auth-changed";

/** Call after signing in or out so every mounted useSession() refreshes. */
export function notifyAuthChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}

/** The signed-in user (or null), loaded from the server session cookie. `ready` is false until the first answer. Display only: the server enforces access. */
export function useSession(): { session: PublicSession | null; ready: boolean } {
  const [state, setState] = useState<{ session: PublicSession | null; ready: boolean }>({ session: null, ready: false });
  const load = useCallback(async () => {
    try { setState({ session: await getSession(), ready: true }); } catch { setState({ session: null, ready: true }); }
  }, []);
  useEffect(() => {
    void load();
    const again = () => { void load(); };
    window.addEventListener(EVENT, again);
    window.addEventListener("focus", again);
    return () => { window.removeEventListener(EVENT, again); window.removeEventListener("focus", again); };
  }, [load]);
  return state;
}
