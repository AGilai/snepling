import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import { useState } from "react";
import { Save, Home, UserRound } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveManagerProfile, saveSiteContent } from "@/lib/content.functions";

const parent = getRouteApi("/_authenticated/admin");
export const Route = createFileRoute("/_authenticated/admin/content")({head: () => ({ meta: [{"title": "עריכת כותרות ופרופיל – סנפלינג ישראל"}, {"name": "description", "content": "עדכון תוכן האתר ופרופיל המנהל."}, {"property": "og:title", "content": "עריכת כותרות ופרופיל – סנפלינג ישראל"}, {"property": "og:description", "content": "עדכון תוכן האתר ופרופיל המנהל."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),  component: ContentPage });

function ContentPage() {
  const initial = parent.useLoaderData();
  const saveContent = useServerFn(saveSiteContent);
  const saveProfile = useServerFn(saveManagerProfile);
  const home = (initial.content.find((r) => r.content_key === "home")?.content ?? {}) as Record<string, string>;
  const [homeTitle, setHomeTitle] = useState(home["title"] ?? "סנפלינג – נקודות גלישה בכל הארץ");
  const [homeSubtitle, setHomeSubtitle] = useState(home["subtitle"] ?? "בחרו אזור ורמת קושי ומצאו את המסלול הבא שלכם.");
  const [displayName, setDisplayName] = useState(initial.profile?.display_name ?? "");
  const [jobTitle, setJobTitle] = useState(initial.profile?.job_title ?? "מנהל האתר");
  const [avatarUrl, setAvatarUrl] = useState(initial.profile?.avatar_url ?? "");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(task: () => Promise<unknown>) { setBusy(true); setMsg(""); try { await task(); setMsg("השינויים נשמרו בהצלחה."); } catch (e) { setMsg(e instanceof Error ? e.message : "השמירה נכשלה."); } setBusy(false); }
  return (
    <div className="space-y-7">
      {msg && <p role="status" className="rounded-lg bg-muted p-3 font-bold">{msg}</p>}
      <section><h2 className="mb-3 flex items-center gap-2 font-display text-2xl"><Home className="text-primary" />כותרות דף הבית</h2>
        <div className="grid gap-3 rounded-lg border bg-card p-4">
          <Label htmlFor="home-title">כותרת ראשית</Label><Input id="home-title" value={homeTitle} onChange={(e) => setHomeTitle(e.target.value)} maxLength={200} />
          <Label htmlFor="home-subtitle">כותרת משנה</Label><Input id="home-subtitle" value={homeSubtitle} onChange={(e) => setHomeSubtitle(e.target.value)} maxLength={500} />
          <Button className="justify-self-start" disabled={busy} onClick={() => run(() => saveContent({ data: { key: "home", content: { title: homeTitle, subtitle: homeSubtitle } } }))}><Save />שמירת כותרות</Button>
        </div></section>
      <section><h2 className="mb-3 flex items-center gap-2 font-display text-2xl"><UserRound className="text-primary" />פרופיל מנהל</h2>
        <div className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-2">
          <div><Label htmlFor="profile-name">שם לתצוגה</Label><Input id="profile-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={100} /></div>
          <div><Label htmlFor="job">תפקיד</Label><Input id="job" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} maxLength={100} /></div>
          <div className="sm:col-span-2"><Label htmlFor="avatar">כתובת תמונת פרופיל</Label><Input id="avatar" dir="ltr" value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} maxLength={1000} /></div>
          <Button className="justify-self-start" disabled={busy} onClick={() => run(() => saveProfile({ data: { displayName, jobTitle, avatarUrl } }))}><Save />שמירת פרופיל</Button>
        </div></section>
    </div>
  );
}
