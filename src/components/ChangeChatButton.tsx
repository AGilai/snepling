import { useEffect, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { Bot } from "lucide-react";
import { useSession } from "@/lib/client-auth";
import { SERVER_OFF_MS } from "@/lib/change-chat-ui";
import { getChangeChat } from "@/lib/change-chat.functions";

/** Floating "request a change" button for admins. Green dot = the watcher checked in within 6 minutes, amber = it's off. */
export function ChangeChatButton() {
  const { session } = useSession();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const isAdmin = !!session?.isAdmin;
  const [online, setOnline] = useState<boolean | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    const check = () =>
      getChangeChat({ data: undefined })
        .then((r) => {
          if (cancelled) return;
          const last = r.heartbeat ? Date.parse(r.heartbeat.last_check_at) : NaN;
          setOnline(Number.isFinite(last) && Date.parse(r.now) - last < SERVER_OFF_MS);
        })
        .catch(() => { if (!cancelled) setOnline(false); });
    void check();
    const t = setInterval(() => void check(), 60_000);
    return () => { cancelled = true; clearInterval(t); };
  }, [isAdmin]);

  if (!isAdmin || path === "/changes" || path.startsWith("/changes/")) return null;
  return (
    <Link
      to="/changes"
      className="fixed bottom-4 left-4 z-[900] flex min-h-14 items-center gap-2.5 rounded-full bg-primary px-6 py-3.5 text-base font-bold text-primary-foreground shadow-lg shadow-primary/40 transition-colors hover:bg-primary/90"
    >
      <span className={`h-2.5 w-2.5 rounded-full ring-2 ring-primary ${online === false ? "bg-amber-400" : online ? "bg-emerald-300" : "bg-primary-foreground/50"}`} aria-hidden />
      <Bot className="h-5 w-5" aria-hidden />
      בקשת שינוי
      <span className="sr-only">{online === false ? " (השרת כבוי)" : online ? " (מחובר)" : ""}</span>
    </Link>
  );
}
