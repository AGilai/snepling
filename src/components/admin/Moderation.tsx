import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Check, X, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { moderateSubmission } from "@/lib/spots.functions";
import { StoredImage, STORED_PREFIX } from "@/components/StoredImage";

type Item = { id: string; spot_id: string; author_name: string; body: string; image_url: string | null; created_at: string; rating?: number | null };

export function Moderation({ items, spotNames }: { items: Item[]; spotNames: Record<string, string> }) {
  const moderate = useServerFn(moderateSubmission);
  const [list, setList] = useState(items);
  const [err, setErr] = useState("");
  async function act(id: string, status: "approved" | "rejected") {
    setErr("");
    try { await moderate({ data: { id, status } }); setList((l) => l.filter((x) => x.id !== id)); }
    catch (e) { setErr(e instanceof Error ? e.message : "הפעולה נכשלה."); }
  }
  if (!list.length) return <p className="rounded-lg border bg-card p-4 text-muted-foreground">אין הערות, דירוגים או תמונות שממתינים לאישור.</p>;
  return (
    <div className="space-y-3">
      {err && <p role="alert" className="font-bold text-destructive">{err}</p>}
      {list.map((n) => (
        <div key={n.id} className="rounded-lg border bg-card p-3">
          <div className="text-sm"><b>{spotNames[n.spot_id] ?? n.spot_id}</b> · {n.author_name} · {new Date(n.created_at).toLocaleDateString("he-IL")}</div>
          {n.rating ? <div className="mt-2 flex items-center gap-1 rounded-md bg-muted px-2 py-1 w-fit font-bold">דירוג לאישור: {[1,2,3,4,5].map((v) => <Star key={v} className={`h-5 w-5 ${v <= n.rating! ? "fill-warning text-warning" : "text-muted-foreground"}`} />)} ({n.rating}/5)</div> : null}
          {n.body && <p className="mt-1 whitespace-pre-line">{n.body}</p>}
          {n.image_url && <StoredImage src={STORED_PREFIX + n.image_url} alt="תמונה ממתינה" className="mt-2 max-h-60 rounded-md object-cover" />}
          <div className="mt-3 flex gap-2">
            <Button className="min-h-11" onClick={() => act(n.id, "approved")}><Check />אישור ופרסום</Button>
            <Button className="min-h-11" variant="outline" onClick={() => act(n.id, "rejected")}><X />דחייה</Button>
          </div>
        </div>
      ))}
    </div>
  );
}
