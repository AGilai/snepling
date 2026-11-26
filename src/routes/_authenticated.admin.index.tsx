import { createFileRoute, Link, getRouteApi } from "@tanstack/react-router";
import { MapPinned, Plus, ShoppingBag, ImageUp, MessagesSquare, FileText, Inbox, BookOpen, Users } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/")({head: () => ({ meta: [{"title": "מרכז הניהול – סנפלינג ישראל"}, {"name": "description", "content": "קטגוריות ניהול האתר."}, {"property": "og:title", "content": "מרכז הניהול – סנפלינג ישראל"}, {"property": "og:description", "content": "קטגוריות ניהול האתר."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),  component: Dashboard });

const cats = [
  { to: "/admin/spots" as const, title: "עריכת נחלים", text: "כל הפרטים בדף הנחל", i: MapPinned },
  { to: "/admin/spots/$id" as const, params: { id: "new" }, title: "הוספת נחל חדש", text: "מיקום, מפלים, תמונות", i: Plus },
  { to: "/admin/products" as const, title: "מוצרים בחנות", text: "הוספה ועריכה של מוצרים", i: ShoppingBag },
  { to: "/admin/courses" as const, title: "קורסים וסרטוני הסבר", text: "העלאה ועריכת שיעורים", i: BookOpen },
  { to: "/admin/members" as const, title: "נרשמים באתר", text: "שמות, דוא״ל ותאריך הרשמה", i: Users },
  { to: "/admin/moderation" as const, title: "אישור תמונות והערות", text: "מה שממתין לפרסום", i: ImageUp },
  { to: "/admin/comments" as const, title: "תגובות אחרונות", text: "כל מה שמשתמשים כתבו", i: MessagesSquare },
  { to: "/admin/messages" as const, title: "פניות מבקרים", text: "הודעות מטופס צור קשר", i: Inbox },
  { to: "/admin/content" as const, title: "כותרות ופרופיל", text: "טקסטים בדף הבית ופרטי המנהל", i: FileText, Inbox },
];

function Dashboard() {
  const state = getRouteApi("/_authenticated/admin").useLoaderData();
  return (
    <>
      <h2 className="mb-4 font-display text-3xl">מה תרצה לעשות?</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {cats.filter((c) => state.isAdmin || c.to.startsWith("/admin/spots")).map((c) => (
          <Link key={c.title} to={c.to} params={c.params as never} className="grid min-h-32 content-between rounded-lg border-2 bg-card p-4 transition-colors hover:border-primary">
            <c.i className="h-8 w-8 text-primary" />
            <div><h3 className="text-lg font-extrabold">{c.title}</h3><p className="text-sm text-muted-foreground">{c.text}</p></div>
          </Link>
        ))}
      </div>
    </>
  );
}
