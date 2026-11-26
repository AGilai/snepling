import { createFileRoute } from "@tanstack/react-router";
import { listPendingSubmissions, listSpots } from "@/lib/spots.functions";
import { Moderation } from "@/components/admin/Moderation";

export const Route = createFileRoute("/_authenticated/admin/moderation")({head: () => ({ meta: [{"title": "אישור הערות ודירוגים – סנפלינג ישראל"}, {"name": "description", "content": "בדיקת תוכן מטיילים לפני פרסומו."}, {"property": "og:title", "content": "אישור הערות ודירוגים – סנפלינג ישראל"}, {"property": "og:description", "content": "בדיקת תוכן מטיילים לפני פרסומו."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }), 
  loader: async () => { const [items, spots] = await Promise.all([listPendingSubmissions(), listSpots()]); return { items, spotNames: Object.fromEntries(spots.map((s) => [s.id, s.name])) }; },
  component: () => { const { items, spotNames } = Route.useLoaderData(); return <><h2 className="mb-4 font-display text-3xl">ממתין לאישור — הערות, דירוגים ותמונות</h2><Moderation items={items} spotNames={spotNames} /></>; },
});
