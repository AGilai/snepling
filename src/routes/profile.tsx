import { createFileRoute, Link } from "@tanstack/react-router";
import { Bookmark, Clock3, MapPinned, UserRound } from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";

export const Route = createFileRoute("/profile")({
  head: () => ({ meta: [{ title: "האזור האישי – סנפלינג ישראל" }, { name: "description", content: "אזור אישי לדוגמה למטיילי סנפלינג." }, { property: "og:title", content: "האזור האישי – סנפלינג ישראל" }, { property: "og:description", content: "שמירת מסלולים ויומן פעילות בפלטפורמת סנפלינג ישראל." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: ProfilePage,
});
function ProfilePage() {
  return <div className="min-h-screen bg-background"><SiteHeader /><main className="mx-auto max-w-3xl space-y-5 px-4 py-8">
    <div className="flex items-center gap-3"><span className="rounded-2xl bg-primary p-3 text-primary-foreground"><UserRound /></span><div><p className="text-sm font-bold text-primary">תצוגה לדוגמה</p><h1 className="font-display text-3xl">האזור האישי בסנפלינג</h1></div></div>
    <div className="rounded-2xl border-2 border-dashed border-border bg-card p-5"><h2 className="text-xl font-extrabold">שלום, מטיילים</h2><p className="mt-2 text-muted-foreground">כאן תוכלו בעתיד לשמור מסלולים, לעקוב אחרי ציוד ולתעד יציאות. אין כרגע הרשמה או שמירת מידע אישי.</p></div>
    <div className="grid gap-3 sm:grid-cols-3">{[{i:Bookmark,t:"מסלולים שמורים",v:"0"},{i:Clock3,t:"יציאות אחרונות",v:"אין עדיין"},{i:MapPinned,t:"דיווחי שטח",v:"0"}].map(({i:I,t,v})=><div key={t} className="rounded-2xl border bg-card p-4"><I className="text-primary"/><p className="mt-4 text-sm text-muted-foreground">{t}</p><p className="text-xl font-extrabold">{v}</p></div>)}</div>
    <Link to="/" className="inline-block font-bold text-primary">חזרה למפת סנפלינג ←</Link>
  </main></div>;
}
