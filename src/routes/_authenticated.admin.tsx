import { createFileRoute, Link, Outlet, useNavigate, useLocation } from "@tanstack/react-router";
import { LogOut, Home, ShieldCheck, LayoutGrid } from "lucide-react";
import { Button } from "@/components/ui/button";
import { signOut } from "@/lib/auth.functions";
import { notifyAuthChanged } from "@/lib/client-auth";
import { getManagerState } from "@/lib/content.functions";

export const Route = createFileRoute("/_authenticated/admin")({
  loader: () => getManagerState(),
  head: () => ({ meta: [{ title: "ניהול – סנפלינג ישראל" }, { name: "description", content: "ממשק הניהול של סנפלינג ישראל." }, { property: "og:title", content: "ניהול – סנפלינג ישראל" }, { property: "og:description", content: "ניהול האתר סנפלינג ישראל." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: AdminLayout,
});

function AdminLayout() {
  const state = Route.useLoaderData();
  const nav = useNavigate();
  const location = useLocation();
  async function logout() { await signOut(); notifyAuthChanged(); await nav({ to: "/", replace: true }); }
  if (!state.isAdmin && (!state.isEditor || !(location.pathname === "/admin" || location.pathname === "/admin/" || location.pathname.startsWith("/admin/spots")))) return (
    <main className="grid min-h-screen place-items-center bg-background p-4"><section className="max-w-md rounded-lg border-2 bg-card p-6 text-center"><ShieldCheck className="mx-auto h-10 w-10 text-primary" /><h1 className="mt-3 font-display text-2xl">אין לחשבון זה הרשאת ניהול</h1><p className="mt-2 text-muted-foreground">הממשק זמין רק למנהל האתר.</p><Button asChild className="mt-4 min-h-12 w-full"><Link to="/">חזרה לאתר</Link></Button></section></main>
  );
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-[1000] border-b bg-secondary text-secondary-foreground">
        <div className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
          <Link to="/admin" className="min-w-0"><h1 className="truncate font-display text-2xl">ניהול סנפלינג ישראל</h1><p className="truncate text-sm opacity-80">{state.profile?.display_name || "מנהל האתר"}</p></Link>
          <div className="flex gap-1">
            <Button asChild variant="ghost" size="icon" aria-label="כל הקטגוריות"><Link to="/admin"><LayoutGrid /></Link></Button>
            <Button asChild variant="ghost" size="icon" aria-label="צפייה באתר"><Link to="/"><Home /></Link></Button>
            <Button variant="ghost" size="icon" aria-label="התנתקות" onClick={logout}><LogOut /></Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6"><Outlet /></main>
    </div>
  );
}
