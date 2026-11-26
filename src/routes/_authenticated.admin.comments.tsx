import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { listRecentSubmissions, listSpots, deleteSubmission } from "@/lib/spots.functions";
import { StoredImage, STORED_PREFIX } from "@/components/StoredImage";

const label = { pending: "ממתין", approved: "פורסם", rejected: "נדחה" } as Record<string, string>;

export const Route = createFileRoute("/_authenticated/admin/comments")({head: () => ({ meta: [{"title": "ניהול תגובות – סנפלינג ישראל"}, {"name": "description", "content": "צפייה ומחיקת תגובות מטיילים."}, {"property": "og:title", "content": "ניהול תגובות – סנפלינג ישראל"}, {"property": "og:description", "content": "צפייה ומחיקת תגובות מטיילים."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }), 
  loader: async () => { const [items, spots] = await Promise.all([listRecentSubmissions(), listSpots()]); return { items, names: Object.fromEntries(spots.map((s) => [s.id, s.name])) as Record<string, string> }; },
  component: Comments,
});

function Comments() {
  const { items: initial, names } = Route.useLoaderData();
  const [items, setItems] = useState(initial);
  const del = useServerFn(deleteSubmission);
  async function remove(id: string) { if (!confirm("למחוק את התגובה לצמיתות?")) return; try { await del({ data: { id } }); setItems((l) => l.filter((x) => x.id !== id)); } catch (e) { alert(e instanceof Error ? e.message : "המחיקה נכשלה."); } }
  return (
    <>
      <h2 className="mb-4 font-display text-3xl">תגובות אחרונות</h2>
      {items.length === 0 && <p className="rounded-lg border bg-card p-4 text-muted-foreground">עדיין אין תגובות.</p>}
      <ul className="space-y-3">
        {items.map((n) => (
          <li key={n.id} className="rounded-lg border bg-card p-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Link to="/spots/$id" params={{ id: n.spot_id }} className="font-bold text-primary">{names[n.spot_id] ?? n.spot_id}</Link>
              <span>· {n.author_name} · {new Date(n.created_at).toLocaleString("he-IL")}</span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-bold">{label[n.status] ?? n.status}</span>
            </div>
            {n.rating ? <div className="mt-1 flex gap-0.5" aria-label={`דירוג ${n.rating}`}>{[1,2,3,4,5].map((v) => <Star key={v} className={`h-4 w-4 ${v <= n.rating! ? "fill-warning text-warning" : "text-muted-foreground"}`} />)}</div> : null}
            {n.body && <p className="mt-1 whitespace-pre-line">{n.body}</p>}
            {n.image_url && <StoredImage src={STORED_PREFIX + n.image_url} alt="תמונה" className="mt-2 max-h-48 rounded-md object-cover" />}
            <Button size="sm" variant="destructive" className="mt-2" onClick={() => remove(n.id)}><Trash2 />מחיקה</Button>
          </li>
        ))}
      </ul>
    </>
  );
}
