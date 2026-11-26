import { ImageLinkedTextEditor } from "@/components/ImageLinkedText";
import { normalizeGearReferences, type ImageReference } from "@/lib/image-references";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useNavigate } from "@tanstack/react-router";
import { Plus, Save, Trash2, ImagePlus, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { REGIONS, DIFFICULTIES, type Spot, type Waterfall } from "@/data/spots";
import { saveSpot } from "@/lib/spots.functions";
import { LocationPicker } from "@/components/admin/LocationPicker";
import { StoredImage, StoredVideo, STORED_PREFIX } from "@/components/StoredImage";
import { ROUTE_TYPES, routeTypeSchema, fieldsForRouteType } from "@/data/route-types";
import { SPOT_VIDEO_ACCEPT, validateSpotVideo } from "@/lib/spot-save";

const blank: Spot = { id: "", name: "", region: "צפון", difficulty: "בינוני", lat: 31.5, lng: 35, height: 0, duration: "", length: "", waterfallCount: 0, waterState: "", season: "", ropeLength: "", summary: "", description: "", gear: [], directions: "", parking: "", shuttle: "", exit: "", images: [], waterfalls: [] };
const area = "min-h-24 w-full rounded-md border bg-background p-3";

export function SpotEditor({ initial }: { initial: Spot | null }) {
  const save = useServerFn(saveSpot);
  const navigate = useNavigate();
  const isNew = !initial;
  const [s, setS] = useState<Spot>(initial ?? { ...blank, routeType: "נחל" });
  const [gearText, setGearText] = useState((initial?.gear ?? []).join("\n"));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const set = <K extends keyof Spot>(k: K, v: Spot[K]) => setS((p) => ({ ...p, [k]: v }));
  const setWf = (i: number, k: keyof Waterfall, v: string) => setS((p) => ({ ...p, waterfalls: p.waterfalls.map((w, j) => (j === i ? { ...w, [k]: k === "height" ? Number(v) : v } : w)) }));
  const tf = fieldsForRouteType(s.routeType);
  const imageChoices = [...new Set([...s.images, ...(s.aerialImage ? [s.aerialImage] : [])])];
  const linkedProps = (key: string) => ({
    images: imageChoices, references: s.imageReferences?.[key] ?? [],
    onReferencesChange: (refs: ImageReference[]) => setS((p) => ({ ...p, imageReferences: { ...p.imageReferences, [key]: refs } })),
  });

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    const added: string[] = [];
    for (const f of Array.from(files)) {
      const path = `official/${crypto.randomUUID()}.${f.name.split(".").pop()?.toLowerCase() || "jpg"}`;
      const { error } = await supabase.storage.from("spot-photos").upload(path, f, { contentType: f.type });
      if (!error) added.push(STORED_PREFIX + path);
    }
    setS((p) => ({ ...p, images: [...p.images, ...added] }));
    setMsg(added.length ? "התמונות הועלו — לחצו שמירה כטיוטה או פרסום." : "העלאת התמונות נכשלה.");
    setBusy(false);
  }

  async function uploadVideos(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setMsg("");
    const added: string[] = [];
    const failed: string[] = [];
    try {
      for (const f of Array.from(files)) {
        try {
          validateSpotVideo(f);
          const ext = f.name.split(".").pop()?.toLowerCase() || "mp4";
          const contentType = f.type || (ext === "webm" ? "video/webm" : ext === "mp4" ? "video/mp4" : "video/ogg");
          const path = `official/${crypto.randomUUID()}.${ext}`;
          const { error } = await supabase.storage.from("spot-photos").upload(path, f, { contentType });
          if (error) throw new Error("ההעלאה נכשלה. ודאו שאתם מחוברים כמנהל או כעורך ונסו שוב.");
          added.push(STORED_PREFIX + path);
        } catch (e) { failed.push(`${f.name}: ${e instanceof Error ? e.message : "ההעלאה נכשלה."}`); }
      }
      setS((p) => ({ ...p, videos: [...(p.videos ?? []), ...added] }));
      setMsg([added.length ? "הסרטונים הועלו — לחצו שמירה כטיוטה או פרסום." : "", ...failed].filter(Boolean).join("\n"));
    } finally {
      setBusy(false);
    }
  }

  async function uploadAerial(f: File | undefined) {
    if (!f) return;
    setBusy(true);
    const path = `official/${crypto.randomUUID()}.${f.name.split(".").pop()?.toLowerCase() || "jpg"}`;
    const { error } = await supabase.storage.from("spot-photos").upload(path, f, { contentType: f.type });
    if (error) setMsg("העלאת התמונה נכשלה."); else { set("aerialImage", STORED_PREFIX + path); setMsg("התמונה האווירית הועלתה — לחצו שמירה כטיוטה או פרסום."); }
    setBusy(false);
  }

  async function submit(published: boolean) {
    setBusy(true); setMsg("");
    try {
      if (s.extraParking && (!s.extraParking.lat || !s.extraParking.lng)) throw new Error("יש לבחור מיקום לחניון הנוסף או להסיר אותו.");
      const { draft: _d, ...base } = s as Spot & { draft?: boolean };
      const data = { ...base, gear: gearText.split("\n").map((g) => g.trim()).filter(Boolean), waterfallCount: s.waterfallCount || s.waterfalls.length, height: s.height || Math.max(0, ...s.waterfalls.map((w) => w.height)) };
      if (data.imageReferences) data.imageReferences = { ...data.imageReferences, gear: normalizeGearReferences(gearText, data.imageReferences["gear"] ?? []) };
      await save({ data: { ...data, createNew: isNew, published } });
      await navigate({ to: "/admin/spots/$id", params: { id: data.id }, replace: true });
      setMsg(published ? "הנחל נשמר ופורסם באתר." : "נשמר כטיוטה — הנחל גלוי רק למנהלים ולעורכים.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "השמירה נכשלה.");
    }
    setBusy(false);
  }

  const field = (k: keyof Spot, label: string, opts: { type?: string; dir?: string } = {}) => (
    <div><Label htmlFor={`f-${k}`}>{label}</Label>{opts.type === "number" ? <Input id={`f-${k}`} type="number" dir={opts.dir} step="any" value={String(s[k] ?? "")} onChange={(e) => set(k, Number(e.target.value) as never)} /> : <ImageLinkedTextEditor {...linkedProps(k)} id={`f-${k}`} {...(opts.dir ? { dir: opts.dir } : {})} value={String(s[k] ?? "")} onChange={(value) => set(k, value as never)} />}</div>
  );

  return (
    <div className="grid gap-4 rounded-lg border bg-card p-4">

      <h3 className="font-display text-xl">פרטים כלליים</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {field("name", "שם המסלול")}
        <div><Label htmlFor="f-route-type">סוג מסלול</Label><select id="f-route-type" className="min-h-10 w-full rounded-md border bg-background px-3" value={s.routeType ?? ""} onChange={(e) => set("routeType", e.target.value ? routeTypeSchema.parse(e.target.value) : undefined)}><option value="">לא הוגדר</option>{ROUTE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select></div>
        <div><Label htmlFor="f-id">מזהה לכתובת (באנגלית, למשל nahal-amud)</Label><Input id="f-id" dir="ltr" value={s.id} disabled={!isNew} onChange={(e) => set("id", e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))} /></div>
        <div><Label htmlFor="f-region">אזור</Label><select id="f-region" className="min-h-10 w-full rounded-md border bg-background px-3" value={s.region} onChange={(e) => set("region", e.target.value as Spot["region"])}>{REGIONS.map((r) => <option key={r}>{r}</option>)}</select></div>
        <div><Label htmlFor="f-diff">רמת קושי</Label><select id="f-diff" className="min-h-10 w-full rounded-md border bg-background px-3" value={s.difficulty} onChange={(e) => set("difficulty", e.target.value as Spot["difficulty"])}>{DIFFICULTIES.map((d) => <option key={d}>{d}</option>)}</select></div>
      </div>

      <h3 className="font-display text-xl">מיקום</h3>
      <LocationPicker lat={s.lat} lng={s.lng} onChange={(lat, lng) => setS((x) => ({ ...x, lat, lng }))} />

      <h3 className="font-display text-xl">נתוני המסלול</h3>
      <p className="text-sm text-muted-foreground">כדי להסתיר שדה מהמבקרים באתר — כתבו בו מקף (-) או השאירו אותו ריק. מסלול ללא מפלים (למשל מערה) לא יציג את טבלת המפלים.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {field("length", "אורך")}{field("duration", "משך")}{tf.rope && field("ropeLength", "חבל נדרש")}
        {tf.waterfalls && field("waterfallCount", "מספר מפלים", { type: "number" })}{tf.waterfalls && field("height", "מפל מרבי (מ׳)", { type: "number" })}{tf.water && field("waterState", "מצב מים")}
        {field("season", "עונה")}
      </div>
      <div><Label htmlFor="f-summary">תקציר</Label><ImageLinkedTextEditor {...linkedProps("summary")} multiline id="f-summary" className={area} value={s.summary} onChange={(value) => set("summary", value)} maxLength={1000} /></div>
      <div><Label htmlFor="f-desc">תיאור המסלול</Label><ImageLinkedTextEditor {...linkedProps("description")} multiline id="f-desc" className={`${area} min-h-36`} value={s.description} onChange={(value) => set("description", value)} maxLength={8000} /></div>

      {tf.waterfalls && <><div className="flex items-center justify-between"><h3 className="font-display text-xl">מפלים ועיגונים</h3>
        <Button type="button" size="sm" variant="outline" onClick={() => set("waterfalls", [...s.waterfalls, { name: `מפל ${s.waterfalls.length + 1}`, height: 0, station: "", bolts: "", inspected: "לא אומת" }])}><Plus />מפל</Button></div>
      {s.waterfalls.map((w, i) => (
        <div key={i} className="grid gap-2 rounded-md border bg-background p-3 sm:grid-cols-3">
          <ImageLinkedTextEditor {...linkedProps(`waterfalls.${i}.name`)} aria-label="שם המפל" placeholder="שם" value={w.name} onChange={(value) => setWf(i, "name", value)} />
          <Input aria-label="גובה" type="number" placeholder="גובה (מ׳)" value={w.height} onChange={(e) => setWf(i, "height", e.target.value)} />
          <ImageLinkedTextEditor {...linkedProps(`waterfalls.${i}.station`)} aria-label="סוג עמדה" placeholder="סוג עמדה" value={w.station} onChange={(value) => setWf(i, "station", value)} />
          <ImageLinkedTextEditor {...linkedProps(`waterfalls.${i}.bolts`)} aria-label="בולטים" placeholder="בולטים/עיגון" value={w.bolts} onChange={(value) => setWf(i, "bolts", value)} />
          <ImageLinkedTextEditor {...linkedProps(`waterfalls.${i}.inspected`)} aria-label="בדיקה אחרונה" placeholder="בדיקה אחרונה" value={w.inspected} onChange={(value) => setWf(i, "inspected", value)} />
          <div className="flex gap-2"><ImageLinkedTextEditor {...linkedProps(`waterfalls.${i}.notes`)} aria-label="הערות" placeholder="הערות" value={w.notes ?? ""} onChange={(value) => setWf(i, "notes", value)} />
            <Button type="button" size="icon" variant="ghost" aria-label="מחיקת מפל" onClick={() => setS((p) => ({ ...p, waterfalls: p.waterfalls.filter((_, j) => j !== i), imageReferences: Object.fromEntries(Object.entries(p.imageReferences ?? {}).flatMap(([key, refs]) => { const match = key.match(/^waterfalls\.(\d+)\.(.+)$/); if (!match) return [[key, refs]]; const index = Number(match[1]); return index === i ? [] : [[`waterfalls.${index > i ? index - 1 : index}.${match[2]}`, refs]]; })) }))}><Trash2 /></Button></div>
        </div>
      ))}</>}

      <div><Label htmlFor="f-gear">ציוד מומלץ (פריט בכל שורה)</Label><ImageLinkedTextEditor {...linkedProps("gear")} multiline id="f-gear" className={area} value={gearText} onChange={setGearText} /></div>

      <h3 className="font-display text-xl">הגעה ולוגיסטיקה</h3>
      <div><Label htmlFor="f-dir">הוראות הגעה</Label><ImageLinkedTextEditor {...linkedProps("directions")} multiline id="f-dir" className={area} value={s.directions} onChange={(value) => set("directions", value)} maxLength={3000} /></div>
      <div className="grid gap-3 sm:grid-cols-3">{field("parking", "חניה")}{field("shuttle", "הקפצה")}{field("exit", "יציאה")}</div>
      <div className="grid gap-3 rounded-md border bg-background p-3">
        <div className="flex items-center justify-between gap-2"><h4 className="font-bold">חניון נוסף לנהגים (לא יוצג על המפה)</h4>
          {s.extraParking ? <Button type="button" size="sm" variant="ghost" onClick={() => set("extraParking", undefined)}><Trash2 />הסרה</Button>
          : <Button type="button" size="sm" variant="outline" onClick={() => set("extraParking", { label: "חניון נוסף", lat: 0, lng: 0 })}><Plus />הוספת חניון</Button>}</div>
        {s.extraParking && <>
          <div><Label htmlFor="f-p2">שם/תיאור החניון</Label><ImageLinkedTextEditor {...linkedProps("extraParking.label")} id="f-p2" value={s.extraParking.label} onChange={(value) => { if (s.extraParking) set("extraParking", { ...s.extraParking, label: value }); }} placeholder="למשל: חניון תחתון – לרכב ההקפצה" /></div>
          <LocationPicker color="#2563eb" lat={s.extraParking.lat || undefined} lng={s.extraParking.lng || undefined} onChange={(lat, lng) => { if (s.extraParking) set("extraParking", { ...s.extraParking, lat, lng }); }} />
        </>}
      </div>

      <h3 className="font-display text-xl">תמונות</h3>
      <div className="flex flex-wrap gap-2">
        {s.images.map((src, i) => (
          <div key={src + i} className="relative">
            <StoredImage src={src} alt={`תמונה ${i + 1}`} className="h-24 w-32 rounded-md object-cover" />
            <button type="button" aria-label="הסרת תמונה" className="absolute left-1 top-1 rounded-full bg-background p-1" onClick={() => set("images", s.images.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
        <label className="flex h-24 w-32 cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed text-sm font-bold"><ImagePlus />העלאה<input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => upload(e.target.files)} /></label>
      </div>

      <h3 className="font-display text-xl">סרטונים</h3>
      <div className="flex flex-wrap gap-2">
        {(s.videos ?? []).map((src, i) => (
          <div key={src + i} className="relative">
            <StoredVideo src={src} className="h-24 w-40 rounded-md object-cover" />
            <button type="button" aria-label="הסרת סרטון" className="absolute left-1 top-1 rounded-full bg-background p-1" onClick={() => set("videos", (s.videos ?? []).filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
        <label className="flex h-24 w-40 cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed text-sm font-bold"><ImagePlus />העלאת סרטון<input aria-label="העלאת סרטון" type="file" accept={SPOT_VIDEO_ACCEPT} disabled={busy} multiple className="sr-only" onChange={(e) => { void uploadVideos(e.target.files); e.target.value = ""; }} /></label>
      </div>

      <h3 className="font-display text-xl">תצוגה אווירית של המסלול</h3>
      <p className="text-sm text-muted-foreground">צילום מסך ממפה או מרחפן עם קו המסלול מסומן.</p>
      <div className="flex flex-wrap items-center gap-3">
        {s.aerialImage && <div className="relative"><StoredImage src={s.aerialImage} alt="תצוגה אווירית" className="h-32 w-48 rounded-md object-cover" /></div>}
        {s.aerialImage && <Button type="button" variant="destructive" onClick={() => { if (confirm("למחוק את התמונה האווירית?")) { set("aerialImage", undefined); setMsg("התמונה האווירית הוסרה — לחצו שמירה כדי לעדכן את האתר."); } }}><Trash2 />מחיקת התמונה האווירית</Button>}
        <label className="flex min-h-12 cursor-pointer items-center gap-2 rounded-md border-2 border-dashed px-3 font-bold"><ImagePlus />{s.aerialImage ? "החלפת התמונה" : "העלאת תמונה אווירית"}<input type="file" accept="image/*" className="sr-only" onChange={(e) => uploadAerial(e.target.files?.[0])} /></label>
      </div>

      {msg && <p role="status" className="whitespace-pre-line rounded-md bg-muted p-3 font-bold">{msg}</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        <Button variant="outline" className="min-h-12 text-base" disabled={busy || !s.name || !s.id} onClick={() => submit(false)}><FileText />שמירה כטיוטה</Button>
        <Button className="min-h-12 text-base" disabled={busy || !s.name || !s.id} onClick={() => submit(true)}><Save />פרסום באתר</Button>
      </div>
    </div>
  );
}
