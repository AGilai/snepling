import { createFileRoute, Link } from "@tanstack/react-router";
import { ShoppingBag } from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { StoredImage } from "@/components/StoredImage";
import { listPublicProducts } from "@/lib/products.functions";

export const Route = createFileRoute("/shop")({
  loader: () => listPublicProducts(),
  errorComponent: () => <div role="alert" className="p-8">טעינת החנות נכשלה.</div>,
  notFoundComponent: () => <div className="p-8">הדף לא נמצא.</div>,
  head: () => ({ meta: [{ title: "חנות סנפלינג – סנפלינג ישראל" }, { name: "description", content: "ציוד סנפלינג: חבלים, קסדות, רתמות וערכות קבוצתיות." }, { property: "og:title", content: "חנות סנפלינג ישראל" }, { property: "og:description", content: "ציוד סנפלינג להשכרה ולקנייה." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: ShopPage,
});

function ShopPage() {
  const products = Route.useLoaderData();
  return (
    <div className="min-h-screen bg-background"><SiteHeader />
      <main className="mx-auto max-w-4xl px-4 py-8">
        <h1 className="flex items-center gap-2 font-display text-3xl"><ShoppingBag />חנות סנפלינג</h1>
        <p className="mt-2 text-muted-foreground">ציוד לגלישה, להשכרה ולמסלול.</p>
        {products.length === 0 && <p className="mt-6 rounded-lg border bg-card p-6 text-center text-muted-foreground">מוצרים יתווספו בקרוב.</p>}
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          {products.map((p) => (
            <article key={p.id} className="overflow-hidden rounded-2xl border-2 bg-card">
              <StoredImage src={p.image_url} alt={p.name} className="h-44 w-full object-cover" />
              <div className="p-4">
                {p.category && <p className="text-xs font-bold text-primary">{p.category}</p>}
                <h2 className="text-xl font-extrabold">{p.name}</h2>
                {p.description && <p className="mt-1 text-sm text-muted-foreground">{p.description}</p>}
                <p className="mt-3 text-lg font-extrabold">₪{Number(p.price).toLocaleString("he-IL")}</p>
                <button disabled className="mt-3 w-full rounded-xl bg-muted px-4 py-3 font-bold text-muted-foreground">הזמנה אונליין — בקרוב</button>
              </div>
            </article>
          ))}
        </div>
        <Link to="/" className="mt-7 inline-block font-bold text-primary">חזרה למפת סנפלינג ←</Link>
      </main>
    </div>
  );
}
