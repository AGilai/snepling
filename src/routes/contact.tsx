import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Send } from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendContactMessage } from "@/lib/contact.functions";

export const Route = createFileRoute("/contact")({
  head: () => ({ meta: [{ title: "צור קשר – סנפלינג ישראל" }, { name: "description", content: "שלחו פנייה לצוות סנפלינג ישראל: שאלות, תיקונים למסלולים והצעות." }, { property: "og:title", content: "צור קשר – סנפלינג ישראל" }, { property: "og:description", content: "שלחו פנייה לצוות סנפלינג ישראל." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Contact,
});

function Contact() {
  const send = useServerFn(sendContactMessage);
  const [f, setF] = useState({ name: "", email: "", message: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg("");
    try { await send({ data: f }); setF({ name: "", email: "", message: "" }); setMsg("תודה! הפנייה התקבלה ונחזור אליכם בהקדם."); }
    catch { setMsg("השליחה נכשלה — בדקו שהאימייל תקין ונסו שוב."); }
    setBusy(false);
  }
  return (
    <div className="min-h-screen bg-background"><SiteHeader />
      <main className="mx-auto max-w-xl px-4 py-6">
        <h1 className="font-display text-3xl">צור קשר</h1>
        <p className="mt-1 text-muted-foreground">שאלה, תיקון למידע על מסלול או הצעה — נשמח לשמוע.</p>
        <form onSubmit={submit} className="mt-5 grid gap-3 rounded-lg border-2 bg-card p-4">
          <div><Label htmlFor="c-name">שם</Label><Input id="c-name" required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="h-12" /></div>
          <div><Label htmlFor="c-email">אימייל</Label><Input id="c-email" type="email" dir="ltr" required maxLength={200} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className="h-12" /></div>
          <div><Label htmlFor="c-msg">הפנייה</Label><textarea id="c-msg" required maxLength={3000} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} className="min-h-32 w-full rounded-md border bg-background p-3" /></div>
          {msg && <p role="status" className="rounded-md bg-muted p-2 font-bold">{msg}</p>}
          <Button className="min-h-12 text-base" disabled={busy}><Send />{busy ? "שולח…" : "שליחת הפנייה"}</Button>
        </form>
      </main>
    </div>
  );
}
