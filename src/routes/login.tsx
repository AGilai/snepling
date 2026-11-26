import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useState } from "react";
import { LockKeyhole, Mountain } from "lucide-react";
import { confirmSignUp, resendCode, signIn, signUp } from "@/lib/auth.functions";
import { notifyAuthChanged } from "@/lib/client-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>) => ({ next: typeof search['next'] === "string" && /^\/(?![\/\\])/.test(search['next']) ? search['next'] : "/" }),
  head: () => ({ meta: [{ title: "כניסה – סנפלינג ישראל" },{ name: "description", content: "כניסה והרשמה לסנפלינג ישראל — להוספת הערות ותמונות למסלולים." },{ property: "og:title", content: "כניסה – סנפלינג ישראל" },{ property: "og:description", content: "כניסה לחשבון בסנפלינג ישראל." },{ property: "og:type", content: "website" },{ name: "twitter:card", content: "summary" }] }),
  component: AdminLogin,
});
function AdminLogin() {
  const nav = useNavigate();
  const { next } = Route.useSearch();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signup, setSignup] = useState(false);
  const [username, setUsername] = useState("");
  const [code, setCode] = useState("");
  const [needCode, setNeedCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function enter() {
    const r = await signIn({ data: { email, password } });
    if (r.status === "confirm") { setNeedCode(true); setMsg("יש לאשר את כתובת האימייל. הזינו את הקוד שנשלח אליכם."); return; }
    notifyAuthChanged();
    await nav({ to: r.session.isAdmin && next === "/" ? "/admin" : next });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg("");
    try {
      if (needCode) { await confirmSignUp({ data: { email, code } }); await enter(); }
      else if (signup) { await signUp({ data: { email, password, username: username.trim() } }); setNeedCode(true); setMsg("נשלח אליכם מייל עם קוד אימות. הזינו אותו כאן."); }
      else await enter();
    } catch (err) { setMsg(err instanceof Error ? err.message : "הפעולה נכשלה."); }
    setBusy(false);
  }

  async function again() {
    setMsg("");
    try { await resendCode({ data: { email } }); setMsg("נשלח קוד חדש."); } catch (err) { setMsg(err instanceof Error ? err.message : "השליחה נכשלה."); }
  }

  return <main className="grid min-h-screen place-items-center bg-background p-4"><section className="w-full max-w-md rounded-lg border-2 bg-card p-6">
    <div className="mb-6 flex items-center gap-3"><span className="rounded-lg bg-primary p-3 text-primary-foreground"><Mountain/></span><div><p className="font-display text-2xl">סנפלינג ישראל</p><h1 className="text-lg font-bold">{needCode ? "אימות כתובת אימייל" : signup ? "הרשמה לאתר" : "כניסה לחשבון"}</h1></div></div>
    <form onSubmit={submit} className="space-y-4">
      {needCode ? <div><Label htmlFor="code">קוד אימות מהמייל</Label><Input id="code" dir="ltr" inputMode="numeric" value={code} onChange={e => setCode(e.target.value)} required maxLength={10} autoComplete="one-time-code"/></div> : <>
        {signup && <div><Label htmlFor="username">שם משתמש (יוצג ליד ההערות שלך)</Label><Input id="username" value={username} onChange={e => setUsername(e.target.value)} required minLength={2} maxLength={40} autoComplete="nickname"/></div>}
        <div><Label htmlFor="email">כתובת אימייל</Label><Input id="email" type="email" dir="ltr" value={email} onChange={e => setEmail(e.target.value)} required maxLength={200} autoComplete="email"/></div>
        <div><Label htmlFor="password">סיסמה</Label><Input id="password" type="password" dir="ltr" value={password} onChange={e => setPassword(e.target.value)} required minLength={8} maxLength={128} autoComplete={signup ? "new-password" : "current-password"}/></div>
      </>}
      {msg && <p role="status" className="rounded-md bg-muted p-3 text-sm">{msg}</p>}
      <Button className="min-h-12 w-full text-base" disabled={busy}>{busy ? "רגע..." : needCode ? "אישור וכניסה" : signup ? "יצירת חשבון" : "כניסה"}</Button>
    </form>
    {needCode
      ? <Button type="button" variant="ghost" className="mt-3 w-full" onClick={again}>שליחת קוד חדש</Button>
      : <Button type="button" variant="ghost" className="mt-3 w-full" onClick={() => { setSignup(!signup); setMsg(""); }}>{signup ? "כבר יש לי חשבון" : "אין לך חשבון? להרשמה"}</Button>}
    <Link to="/" className="mt-3 flex items-center justify-center gap-2 text-sm text-muted-foreground"><LockKeyhole className="h-4 w-4"/>חזרה לאתר</Link>
  </section></main>;
}
