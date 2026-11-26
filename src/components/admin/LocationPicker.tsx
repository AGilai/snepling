import { lazy, Suspense, useState } from "react";
import { ClientOnly } from "@tanstack/react-router";
import { LocateFixed } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const PickerMap = lazy(() => import("./LocationPickerMap"));

export function LocationPicker({ lat, lng, onChange, color }: { lat?: number | undefined; lng?: number | undefined; onChange: (lat: number, lng: number) => void; color?: string | undefined }) {
  const [paste, setPaste] = useState("");
  const [err, setErr] = useState("");
  const set = (a: number, b: number) => onChange(+a.toFixed(5), +b.toFixed(5));
  function applyPaste() {
    const m = paste.match(/(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)/);
    if (!m) { setErr("לא נמצאו קואורדינטות בטקסט."); return; }
    let a = parseFloat(m[1]!), b = parseFloat(m[2]!);
    if (a > b) [a, b] = [b, a]; // in Israel latitude (29–33) is always smaller than longitude (34–36)
    set(a, b); setErr(""); setPaste("");
  }
  return (
    <div className="grid gap-2">
      <p className="text-sm font-bold">לחצו על המפה במקום הנכון — אפשר גם לגרור את הסיכה.</p>
      <div className="overflow-hidden rounded-md border-2">
        <ClientOnly fallback={<div className="h-72 bg-muted" />}><Suspense fallback={<div className="h-72 bg-muted" />}><PickerMap lat={lat} lng={lng} onPick={set} color={color} /></Suspense></ClientOnly>
      </div>
      <div className="flex flex-wrap gap-2">
        <Input className="min-w-0 flex-1" placeholder="או הדביקו קישור / קואורדינטות מ־Google Maps" value={paste} onChange={(e) => setPaste(e.target.value)} />
        <Button type="button" variant="outline" onClick={applyPaste} disabled={!paste}>החלה</Button>
        <Button type="button" variant="outline" onClick={() => navigator.geolocation?.getCurrentPosition((p) => set(p.coords.latitude, p.coords.longitude))}><LocateFixed />המיקום שלי</Button>
      </div>
      {err && <p className="text-sm font-bold text-destructive">{err}</p>}
      {lat && lng ? <p className="text-xs text-muted-foreground" dir="ltr">{lat}, {lng}</p> : <p className="text-xs text-muted-foreground">עדיין לא נבחר מיקום.</p>}
    </div>
  );
}
