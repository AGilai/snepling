import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, ExternalLink } from "lucide-react";
import { getSpotForEditor } from "@/lib/spots.functions";
import { SpotEditor } from "@/components/admin/SpotEditor";

export const Route = createFileRoute("/_authenticated/admin/spots/$id")({head: () => ({ meta: [{"title": "עריכת פרטי נחל – סנפלינג ישראל"}, {"name": "description", "content": "ניהול מיקום, מידע ותמונות הנחל."}, {"property": "og:title", "content": "עריכת פרטי נחל – סנפלינג ישראל"}, {"property": "og:description", "content": "ניהול מיקום, מידע ותמונות הנחל."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }), 
  loader: async ({ params }) => (params.id === "new" ? { spot: null } : { spot: await getSpotForEditor({ data: { id: params.id } }) }),
  component: EditSpot,
});

function EditSpot() {
  const { spot } = Route.useLoaderData();
  const { id } = Route.useParams();
  return (
    <>
      <Link to="/admin/spots" className="mb-3 inline-flex items-center gap-1 font-bold text-primary"><ArrowRight className="h-4 w-4" />לכל הנחלים</Link>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="font-display text-3xl">{spot ? `עריכת ${spot.name}` : "נחל חדש"}{spot?.draft && <span className="ms-2 rounded-full bg-warning px-2 py-0.5 align-middle text-sm">טיוטה</span>}</h2>
        {spot && <Link to="/spots/$id" params={{ id: spot.id }} className="inline-flex items-center gap-1 text-sm font-bold"><ExternalLink className="h-4 w-4" />צפייה בדף</Link>}
      </div>
      <SpotEditor key={id} initial={spot} />
    </>
  );
}
