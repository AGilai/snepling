import { createFileRoute, Link } from "@tanstack/react-router";
import { ExternalLink, RefreshCw, ShieldAlert, TriangleAlert } from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { getOfficialAlerts } from "@/lib/alerts.functions";

export const Route = createFileRoute("/alerts")({
  loader: () => getOfficialAlerts(),
  head: () => ({ meta: [{ title: "התראות מזג אוויר ושיטפונות – סנפלינג ישראל" }, { name: "description", content: "התראות רשמיות של השירות המטאורולוגי לפני יציאה למסלול סנפלינג." }, { property: "og:title", content: "התראות בטיחות – סנפלינג ישראל" }, { property: "og:description", content: "בדיקת התראות מזג אוויר ושיטפונות לפני מסלול סנפלינג." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  pendingComponent: () => <PageShell><div className="rounded-2xl bg-card p-6"><RefreshCw className="inline animate-spin"/> טוענים התראות רשמיות…</div></PageShell>,
  errorComponent: () => <PageShell><Unavailable /></PageShell>,
  component: AlertsPage,
});
const area: Record<string,string>={north:"צפון",center:"מרכז",south:"דרום",country:"כל הארץ"};
const kind: Record<string,string>={flood:"שיטפון/הצפה",storm:"מזג אוויר סוער",general:"התראה כללית",fire:"סכנת שרפות"};
function PageShell({children}:{children:React.ReactNode}){return <div className="min-h-screen bg-background"><SiteHeader/><main className="mx-auto max-w-3xl space-y-5 px-4 py-8">{children}</main></div>}
function Unavailable(){return <div role="alert" className="rounded-2xl border-2 border-warning bg-card p-5"><h2 className="font-display text-xl">המידע החי אינו זמין כרגע</h2><p className="mt-2">אין להסיק מכך שאין התרעות. בדקו ישירות באתר הרשמי לפני היציאה.</p><a href="https://ims.gov.il/he/RSS_ForecastAlerts" target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-2 font-bold text-primary">לשירות המטאורולוגי <ExternalLink className="h-4 w-4"/></a></div>}
function AlertsPage(){const data=Route.useLoaderData();return <PageShell><div><p className="text-sm font-bold text-primary">מקור רשמי · השירות המטאורולוגי הישראלי</p><h1 className="mt-1 flex items-center gap-2 font-display text-3xl"><TriangleAlert/>התראות לסנפלינג ושטפונות</h1><p className="mt-2 text-muted-foreground">נבדק לאחרונה: {new Intl.DateTimeFormat("he-IL",{dateStyle:"short",timeStyle:"short"}).format(new Date(data.checkedAt))}</p></div>
<div className="rounded-2xl border-2 border-destructive/30 bg-destructive/5 p-4"><p className="flex gap-2 font-extrabold"><ShieldAlert className="shrink-0 text-destructive"/>אין לצאת לנחל כשקיים חשש לשיטפונות.</p><p className="mt-1 text-sm">העמוד מסייע בבדיקה אך אינו מחליף בירור מול הרשויות, רשות הטבע והגנים ומוקדי החירום.</p></div>
{data.status==="unavailable"?<Unavailable/>:data.alerts.length===0?<div className="rounded-2xl border bg-card p-6"><h2 className="text-xl font-extrabold">לא נמצאו פריטים בערוצים שנבדקו</h2><p className="mt-2 text-muted-foreground">זה אינו אישור שהמסלול בטוח. תנאי השטח עשויים להשתנות במהירות.</p></div>:<section className="space-y-3"><h2 className="font-display text-2xl">פריטים מערוצי ההתראות</h2><p className="text-sm text-muted-foreground">מועד הפרסום אינו מעיד שההתראה עדיין בתוקף. יש לוודא במקור הרשמי.</p>{data.alerts.map((a,i)=><article key={`${a.title}-${i}`} className="rounded-2xl border-2 border-warning bg-card p-4"><div className="flex flex-wrap gap-2 text-xs font-bold"><span className="rounded-full bg-warning px-2 py-1">{kind[a.kind]??a.kind}</span><span className="rounded-full bg-muted px-2 py-1">{area[a.area]??a.area}</span></div><h3 className="mt-3 text-lg font-extrabold">{a.title}</h3><p className="mt-1">{a.description}</p></article>)}</section>}
<a href={data.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 font-bold text-primary">צפייה במקור הרשמי <ExternalLink className="h-4 w-4"/></a><br/><Link to="/" className="font-bold text-primary">חזרה למפת סנפלינג ←</Link></PageShell>}
