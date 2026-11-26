import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Star, MessageSquare, ImagePlus, Send, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { createSubmission } from "@/lib/spots.functions";
import { StoredImage, STORED_PREFIX } from "@/components/StoredImage";
import { Button } from "@/components/ui/button";

type Note = { id: string; author_name: string; body: string; image_url: string | null; created_at: string; rating?: number | null };

export function SpotNotes({ spotId, notes }: { spotId: string; notes: Note[] }) {
  const submit = useServerFn(createSubmission);
  const [userId, setUserId] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(0);
  useEffect(() => { supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user.id ?? null)); }, []);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!userId) return;
    setBusy(true); setMsg("");
    try {
      let imagePath: string | undefined;
      if (file) {
        if (!file.type.startsWith("image/")) throw new Error("ניתן לצרף קובצי תמונה בלבד.");
        const path = `${userId}/${crypto.randomUUID()}.${file.name.split(".").pop()?.toLowerCase() || "jpg"}`;
        const { error } = await supabase.storage.from("spot-photos").upload(path, file, { contentType: file.type });
        if (error) throw new Error("העלאת התמונה נכשלה.");
        imagePath = path;
      }
      await submit({ data: { spotId, body: body.trim(), imagePath, rating: rating || undefined } });
      setBody(""); setFile(null); setRating(0);
      setMsg("תודה! ההערה התקבלה ותתפרסם לאחר אישור."); setOpen(false);
    } catch (err) { setMsg(err instanceof Error ? err.message : "השליחה נכשלה."); }
    setBusy(false);
  }

  return (
    <section className="border-t-2 py-5">
      <h2 className="mb-3 flex items-center gap-2 font-display text-2xl"><MessageSquare className="h-6 w-6 text-primary" />הערות ותמונות מטיילים</h2>
      {notes.length === 0 && <p className="mb-4 text-muted-foreground">עדיין אין הערות למסלול הזה.</p>}
      <ul className="mb-5 space-y-3">
        {notes.map((n) => (
          <li key={n.id} className="rounded-lg border bg-card p-3">
            <div className="text-sm font-bold">{n.author_name} · <span className="font-normal text-muted-foreground">{new Date(n.created_at).toLocaleDateString("he-IL")}</span></div>
            {n.rating ? <Stars value={n.rating} /> : null}
            {n.body && <p className="mt-1 whitespace-pre-line">{n.body}</p>}
            {n.image_url && <StoredImage src={STORED_PREFIX + n.image_url} alt={`תמונה מ${n.author_name}`} className="mt-2 max-h-72 w-full rounded-md object-cover" />}
          </li>
        ))}
      </ul>
      {msg && !open && <p role="status" className="mb-3 rounded-md bg-muted p-2 text-sm font-bold">{msg}</p>}
      {!open ? (
        userId ? <Button className="min-h-12 w-full text-base" onClick={() => { setOpen(true); setMsg(""); }}><Plus />הוספת הערה, תמונה וכו׳</Button>
        : <Link to="/login" search={{ next: `/spots/${spotId}` }} className="flex min-h-12 items-center justify-center gap-2 rounded-lg bg-primary font-bold text-primary-foreground"><Plus className="h-5 w-5" />הוספת הערה, תמונה וכו׳</Link>
      ) : (
        <form onSubmit={send} className="grid gap-3 rounded-lg bg-muted p-3">
          <div><span className="font-bold">דירוג המסלול</span><div className="mt-1 flex gap-1" role="radiogroup" aria-label="דירוג">{[1,2,3,4,5].map((v) => <button key={v} type="button" role="radio" aria-checked={rating===v} aria-label={`${v} כוכבים`} onClick={() => setRating(rating===v?0:v)} className="p-1"><Star className={`h-8 w-8 ${v<=rating?"fill-warning text-warning":"text-muted-foreground"}`} /></button>)}</div></div>
          <label htmlFor="note" className="font-bold">הוספת הערה או תמונה</label>
          <textarea id="note" value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} className="min-h-24 rounded-md border bg-background p-3" placeholder="מצב המים, עיגונים, טיפים…" />
          <label className="flex min-h-12 cursor-pointer items-center gap-2 rounded-md border-2 border-dashed bg-background px-3 font-bold">
            <ImagePlus className="h-5 w-5 text-primary" />{file ? file.name : "צירוף תמונה"}
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          {msg && <p role="status" className="rounded-md bg-card p-2 text-sm font-bold">{msg}</p>}
          <Button className="min-h-12 text-base" disabled={busy || (!body.trim() && !file && !rating)}><Send />{busy ? "שולח…" : "שליחה לאישור"}</Button>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>ביטול</Button>
          <p className="text-xs text-muted-foreground">כל הערה ותמונה נבדקות לפני פרסום.</p>
        </form>
      )}
    </section>
  );
}

function Stars({ value }: { value: number }) {
  return <div className="mt-1 flex gap-0.5" aria-label={`דירוג ${value} מתוך 5`}>{[1,2,3,4,5].map((v) => <Star key={v} className={`h-4 w-4 ${v<=value?"fill-warning text-warning":"text-muted-foreground"}`} />)}</div>;
}
