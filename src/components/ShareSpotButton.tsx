import { useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export function ShareSpotButton({ name }: { name: string }) {
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);
  async function share() {
    const link = new URL(window.location.pathname, window.location.origin).href;
    setCopied(false); setError(false);
    if (navigator.share) {
      try { await navigator.share({ title: `${name} – סנפלינג ישראל`, url: link }); return; }
      catch (e) { if (e instanceof DOMException && e.name === "AbortError") return; }
    }
    setUrl(link);
  }
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); setError(false); }
    catch { setError(true); }
  }
  return <><Button variant="outline" className="min-h-12 shrink-0" onClick={() => void share()}><Share2 className="h-5 w-5" />שיתוף המסלול</Button><Dialog open={!!url} onOpenChange={(open) => { if (!open) setUrl(""); }}><DialogContent dir="rtl" className="w-[calc(100%-2rem)]"><DialogTitle className="pt-3">שיתוף {name}</DialogTitle><DialogDescription>קישור לעמוד המסלול</DialogDescription><Input aria-label="קישור לשיתוף" dir="ltr" value={url} readOnly onFocus={(e) => e.target.select()} /><Button onClick={() => void copy()}>{copied ? <Check /> : <Copy />}{copied ? "הקישור הועתק" : "העתקת קישור"}</Button>{error && <p role="alert" className="text-destructive">ההעתקה נכשלה. ניתן לבחור ולהעתיק את הקישור מהשדה.</p>}</DialogContent></Dialog></>;
}