import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { LogIn, Settings } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

/** Header entry: "כניסה" when signed out, "ניהול" for admins (display only — the server enforces access). */
export function AccountLink() {
  const [state, setState] = useState<"out" | "user" | "admin" | "editor">("out");
  useEffect(() => {
    async function check() {
      const { data } = await supabase.auth.getSession();
      const uid = data.session?.user.id;
      if (!uid) return setState("out");
      const [{ data: isAdmin }, { data: isEditor }] = await Promise.all([supabase.rpc("has_role", { _user_id: uid, _role: "admin" }), supabase.rpc("has_role", { _user_id: uid, _role: "editor" })]);
      setState(isAdmin ? "admin" : isEditor ? "editor" : "user");
    }
    check();
    const { data: sub } = supabase.auth.onAuthStateChange(() => { setTimeout(check, 0); });
    return () => sub.subscription.unsubscribe();
  }, []);
  const cls = "flex min-h-10 items-center gap-1 rounded-lg px-2 text-xs font-bold sm:px-3 sm:text-sm";
  if (state === "editor") return <Link to="/admin/spots" className={cls}><Settings className="h-4 w-4" /><span>עריכת נחלים</span></Link>;
  if (state === "admin") return <Link to="/admin" className={cls}><Settings className="h-4 w-4" /><span>ניהול</span></Link>;
  if (state === "user") return null;
  return <Link to="/login" search={{ next: "/" }} className={cls}><LogIn className="h-4 w-4" /><span>כניסה</span></Link>;
}
