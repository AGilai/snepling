import { createFileRoute, Link } from "@tanstack/react-router";
import { Plus, ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { listSpotsForEditor } from "@/lib/spots.functions";
import { StoredImage } from "@/components/StoredImage";

export const Route = createFileRoute("/_authenticated/admin/spots/")({head: () => ({ meta: [{"title": "ניהול נחלים – סנפלינג ישראל"}, {"name": "description", "content": "רשימת הנחלים לעריכה."}, {"property": "og:title", "content": "ניהול נחלים – סנפלינג ישראל"}, {"property": "og:description", "content": "רשימת הנחלים לעריכה."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),  loader: () => listSpotsForEditor(), component: SpotsList });

function SpotsList() {
  const spots = Route.useLoaderData();
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3"><h2 className="font-display text-3xl">נחלים</h2>
        <Button asChild className="min-h-12"><Link to="/admin/spots/$id" params={{ id: "new" }}><Plus />הוספת נחל</Link></Button></div>
      <ul className="space-y-2">
        {spots.map((s) => (
          <li key={s.id}><Link to="/admin/spots/$id" params={{ id: s.id }} className="grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-3 rounded-lg border-2 bg-card p-2">
            <StoredImage src={s.images[0]} alt={s.name} className="h-16 w-16 rounded-md object-cover" />
            <div className="min-w-0"><div className="truncate font-extrabold">{s.name}{s.draft && <span className="ms-2 rounded-full bg-warning px-2 py-0.5 text-xs">טיוטה</span>}</div><div className="text-sm text-muted-foreground">{s.region} · {s.difficulty}</div></div>
            <ChevronLeft />
          </Link></li>
        ))}
      </ul>
    </>
  );
}
