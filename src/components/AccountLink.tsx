import { Link, useNavigate } from "@tanstack/react-router";
import { LogIn, LogOut, Settings, UserRound } from "lucide-react";
import { useSession, notifyAuthChanged } from "@/lib/client-auth";
import { signOut } from "@/lib/auth.functions";

/** Header entry: "כניסה" when signed out; otherwise who is signed in, a link to the admin/editor area if allowed, and sign-out.
 *  Display only — the server enforces access. */
export function AccountLink() {
  const { session } = useSession();
  const nav = useNavigate();
  const cls = "flex min-h-10 items-center gap-1 rounded-lg px-2 text-xs font-bold sm:px-3 sm:text-sm";
  if (!session) return <Link to="/login" search={{ next: "/" }} className={cls}><LogIn className="h-4 w-4" /><span>כניסה</span></Link>;
  async function logout() { await signOut(); notifyAuthChanged(); await nav({ to: "/", replace: true }); }
  return (
    <div className="flex items-center">
      {session.isAdmin
        ? <Link to="/admin" className={cls}><Settings className="h-4 w-4" /><span>ניהול</span></Link>
        : session.isEditor ? <Link to="/admin/spots" className={cls}><Settings className="h-4 w-4" /><span>עריכת נחלים</span></Link> : null}
      <span className="flex max-w-[6.5rem] items-center gap-1 px-1 text-xs font-bold sm:max-w-[12rem] sm:px-2 sm:text-sm" title={session.email}>
        <UserRound className="h-4 w-4 shrink-0" /><span className="truncate">{session.username}</span>
      </span>
      <button type="button" onClick={logout} aria-label="התנתקות" title="התנתקות" className="flex min-h-10 min-w-10 items-center justify-center rounded-lg"><LogOut className="h-4 w-4" /></button>
    </div>
  );
}
