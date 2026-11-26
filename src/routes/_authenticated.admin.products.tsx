import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Plus, Save, Trash2, ImagePlus, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { listAllProducts, saveProduct, deleteProduct, type Product } from "@/lib/products.functions";
import { StoredImage, STORED_PREFIX } from "@/components/StoredImage";

export const Route = createFileRoute("/_authenticated/admin/products")({head: () => ({ meta: [{"title": "ניהול מוצרים – סנפלינג ישראל"}, {"name": "description", "content": "הוספה ועריכת מוצרים בחנות."}, {"property": "og:title", "content": "ניהול מוצרים – סנפלינג ישראל"}, {"property": "og:description", "content": "הוספה ועריכת מוצרים בחנות."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),  loader: () => listAllProducts(), component: Products });

type Draft = Omit<Product, "id"> & { id?: string };
const blank: Draft = { name: "", description: "", category: "", price: 0, image_url: null, active: true, sort_order: 0 };

function Products() {
  const products = Route.useLoaderData();
  const router = useRouter();
  const save = useServerFn(saveProduct);
  const remove = useServerFn(deleteProduct);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  async function upload(f: File | undefined) {
    if (!f) return;
    setBusy(true);
    const path = `official/${crypto.randomUUID()}.${f.name.split(".").pop()?.toLowerCase() || "jpg"}`;
    const { error } = await supabase.storage.from("spot-photos").upload(path, f, { contentType: f.type });
    if (error) setMsg("העלאת התמונה נכשלה."); else set("image_url", STORED_PREFIX + path);
    setBusy(false);
  }
  async function run(task: () => Promise<unknown>, ok: string) {
    setBusy(true); setMsg("");
    try { await task(); setMsg(ok); setDraft(null); await router.invalidate(); } catch (e) { setMsg(e instanceof Error ? e.message : "הפעולה נכשלה."); }
    setBusy(false);
  }

  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3"><h2 className="font-display text-3xl">מוצרים בחנות</h2>
        <Button className="min-h-12" onClick={() => { setDraft({ ...blank }); setMsg(""); }}><Plus />הוספת מוצר</Button></div>
      {msg && <p role="status" className="mb-3 rounded-lg bg-muted p-3 font-bold">{msg}</p>}
      {draft && (
        <div className="mb-6 grid gap-3 rounded-lg border-2 border-primary bg-card p-4">
          <h3 className="font-display text-xl">{draft.id ? "עריכת מוצר" : "מוצר חדש"}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label htmlFor="p-name">שם המוצר</Label><Input id="p-name" value={draft.name} onChange={(e) => set("name", e.target.value)} maxLength={200} /></div>
            <div><Label htmlFor="p-cat">קטגוריה</Label><Input id="p-cat" value={draft.category} onChange={(e) => set("category", e.target.value)} placeholder="חבלים, קסדות…" maxLength={100} /></div>
            <div><Label htmlFor="p-price">מחיר (₪)</Label><Input id="p-price" type="number" min={0} step="any" value={draft.price} onChange={(e) => set("price", Number(e.target.value))} /></div>
            <div><Label htmlFor="p-sort">סדר הצגה</Label><Input id="p-sort" type="number" min={0} value={draft.sort_order} onChange={(e) => set("sort_order", Number(e.target.value))} /></div>
          </div>
          <div><Label htmlFor="p-desc">תיאור</Label><textarea id="p-desc" className="min-h-24 w-full rounded-md border bg-background p-3" value={draft.description} onChange={(e) => set("description", e.target.value)} maxLength={3000} /></div>
          <div className="flex items-center gap-3">
            {draft.image_url && <StoredImage src={draft.image_url} alt="תמונת מוצר" className="h-20 w-20 rounded-md object-cover" />}
            <label className="flex min-h-12 cursor-pointer items-center gap-2 rounded-md border-2 border-dashed px-3 font-bold"><ImagePlus />{draft.image_url ? "החלפת תמונה" : "העלאת תמונה"}<input type="file" accept="image/*" className="sr-only" onChange={(e) => upload(e.target.files?.[0])} /></label>
          </div>
          <label className="flex items-center gap-2 font-bold"><input type="checkbox" className="h-5 w-5" checked={draft.active} onChange={(e) => set("active", e.target.checked)} />מוצג בחנות</label>
          <div className="flex gap-2">
            <Button className="min-h-12" disabled={busy || !draft.name} onClick={() => run(() => save({ data: draft }), "המוצר נשמר.")}><Save />שמירה</Button>
            <Button variant="outline" className="min-h-12" onClick={() => setDraft(null)}>ביטול</Button>
          </div>
        </div>
      )}
      {products.length === 0 && !draft && <p className="rounded-lg border bg-card p-4 text-muted-foreground">עדיין אין מוצרים. לחצו „הוספת מוצר”.</p>}
      <ul className="space-y-2">
        {products.map((p) => (
          <li key={p.id} className="grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-3 rounded-lg border-2 bg-card p-2">
            <StoredImage src={p.image_url} alt={p.name} className="h-16 w-16 rounded-md object-cover" />
            <div className="min-w-0"><div className="truncate font-extrabold">{p.name}{!p.active && <span className="ms-2 text-xs text-muted-foreground">(מוסתר)</span>}</div><div className="text-sm text-muted-foreground">{p.category} · ₪{Number(p.price).toLocaleString("he-IL")}</div></div>
            <div className="flex gap-1">
              <Button size="icon" variant="ghost" aria-label="עריכה" onClick={() => { setDraft({ ...p, price: Number(p.price) }); setMsg(""); }}><Pencil /></Button>
              <Button size="icon" variant="ghost" aria-label="מחיקה" disabled={busy} onClick={() => { if (confirm(`למחוק את ${p.name}?`)) run(() => remove({ data: { id: p.id } }), "המוצר נמחק."); }}><Trash2 /></Button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
