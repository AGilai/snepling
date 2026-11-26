import { Link } from "@tanstack/react-router";
import { LogIn, Settings } from "lucide-react";
import { useSession } from "@/lib/client-auth";

/** Header entry: "כניסה" when signed out, "ניהול" for admins (display only — the server enforces access). */
export function AccountLink() {
  const { session } = useSession();
  const state: "out" | "user" | "admin" | "editor" = !session ? "out" : session.isAdmin ? "admin" : session.isEditor ? "editor" : "user";
  const cls = "flex min-h-10 items-center gap-1 rounded-lg px-2 text-xs font-bold sm:px-3 sm:text-sm";
  if (state === "editor") return <Link to="/admin/spots" className={cls}><Settings className="h-4 w-4" /><span>עריכת נחלים</span></Link>;
  if (state === "admin") return <Link to="/admin" className={cls}><Settings className="h-4 w-4" /><span>ניהול</span></Link>;
  if (state === "user") return null;
  return <Link to="/login" search={{ next: "/" }} className={cls}><LogIn className="h-4 w-4" /><span>כניסה</span></Link>;
}
