import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useSession } from "@/lib/client-auth";
import { getChangeChat, sendChangeMessage, startNewConversation, undoLastChange } from "@/lib/change-chat.functions";
import { SERVER_OFF_MS } from "@/lib/change-chat-ui";
import type { ChatMessage } from "@/server/change-chat";

export const Route = createFileRoute("/_authenticated/changes")({
  head: () => ({ meta: [{ title: "הבוט של האתר – סנפלינג ישראל" }, { name: "robots", content: "noindex" }] }),
  component: ChangesPage,
});

type Chat = Awaited<ReturnType<typeof getChangeChat>>;

const STEPS = [
  { key: "understand", label: "הבנה" },
  { key: "change", label: "שינוי" },
  { key: "test", label: "בדיקה" },
  { key: "deploy", label: "העלאה" },
] as const;

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jerusalem" });
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

function nextOpenText(iso?: string | null): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return "בעוד כמה שעות";
  const day = d.toLocaleDateString("he-IL", { weekday: "long", timeZone: "Asia/Jerusalem" });
  return `ב־${day} ${hhmm(iso!)}`;
}

function ChangesPage() {
  const { session, ready } = useSession();
  if (!ready) return <div className="p-8 text-center text-muted-foreground">טוען…</div>;
  if (!session?.isAdmin) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-4 text-center">
        <p className="text-lg font-bold">אין הרשאה</p>
        <Button asChild variant="outline"><Link to="/">לדף הבית</Link></Button>
      </div>
    );
  }
  return <ChatView />;
}

function ChatView() {
  const [chat, setChat] = useState<Chat | null>(null);
  const [skew, setSkew] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const busyRef = useRef(false);
  const undoingRef = useRef(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const [tick, setTick] = useState(0);
  const endRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const r = await getChangeChat({ data: undefined });
      setSkew(Date.parse(r.now) - Date.now());
      setChat(r);
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : "הטעינה נכשלה."); }
  }, []);

  const status = chat?.active?.status;
  const busy = status === "queued" || status === "working";
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    const t = setInterval(() => void load(), busy ? 10_000 : 60_000);
    return () => clearInterval(t);
  }, [load, busy]);
  useEffect(() => {
    if (status !== "working") return;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [status]);
  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [text]);
  const count = chat?.messages.length ?? 0;
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [count, status]);

  const nowMs = Date.now() + skew;
  void tick;
  const last = chat?.heartbeat ? Date.parse(chat.heartbeat.last_check_at) : NaN;
  const serverOff = !!chat && !(Number.isFinite(last) && nowMs - last < SERVER_OFF_MS);
  const budget = chat?.heartbeat?.budget;
  const budgetNoticed = !!chat?.messages.some((m) => m.kind === "budget" && m.request_id === chat.active?.id);
  const budgetBlocked = !!chat && !serverOff && budget?.ok === false && status === "queued" && !budgetNoticed;

  async function send(value: string) {
    const v = value.trim();
    if (!v || busyRef.current) return;
    busyRef.current = true;
    setSending(true);
    try { await sendChangeMessage({ data: { text: v } }); setText(""); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "השליחה נכשלה."); }
    finally { busyRef.current = false; setSending(false); }
  }

  async function newConversation() {
    if (busyRef.current) return;
    busyRef.current = true;
    try { await startNewConversation(); await load(); } catch (e) { setError(e instanceof Error ? e.message : "הפעולה נכשלה."); }
    finally { busyRef.current = false; }
  }

  async function undo() {
    setConfirmUndo(false);
    if (undoingRef.current) return;
    undoingRef.current = true;
    setUndoing(true);
    try { await undoLastChange(); await load(); }
    catch (e) { undoingRef.current = false; setUndoing(false); setError(e instanceof Error ? e.message : "הביטול נכשל."); }
  }

  const headline = !chat ? "טוען…" : serverOff ? "השרת כבוי"
    : status === "working" ? "עובד על בקשה"
    : status === "waiting_reply" ? "מחכה לתשובה שלך"
    : status === "queued" ? "הבקשה בתור"
    : "מחובר · עונה תוך חצי דקה";

  const messages = chat?.messages ?? [];
  const lastMsg = messages.at(-1);
  const undoVisible = !!chat?.undoableRequestId && messages.some((m) => m.kind === "done" && m.request_id === chat.undoableRequestId);
  const showUndoLink = !!chat?.undoableRequestId && !undoVisible && !undoing;

  return (
    <div className="flex h-[100dvh] flex-col bg-background">
      <header className="flex flex-none items-center gap-2 bg-secondary px-3 py-2.5 text-secondary-foreground">
        <Link to="/" aria-label="חזרה לאתר" className="flex min-h-11 min-w-11 items-center justify-center rounded-md hover:bg-secondary-foreground/10"><ArrowRight className="h-5 w-5" /></Link>
        <div className="min-w-0 flex-1">
          <b className="block text-[15px]">הבוט של האתר</b>
          <span className="flex items-center gap-1.5 text-xs opacity-90">
            <i className={`inline-block h-2 w-2 rounded-full ${!chat ? "bg-secondary-foreground/40" : serverOff ? "bg-amber-400" : "bg-emerald-300"}`} />{headline}
          </span>
        </div>
        <button type="button" onClick={() => void newConversation()} className="min-h-9 whitespace-nowrap rounded-full border border-secondary-foreground/45 px-3 text-xs hover:bg-secondary-foreground/10">שיחה חדשה</button>
      </header>
      {showUndoLink && (
        <div className="flex-none border-b border-border bg-card px-3 py-1.5 text-center">
          <button type="button" onClick={() => setConfirmUndo(true)} className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">בטל את השינוי האחרון</button>
        </div>
      )}

      <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto px-3 py-3">
        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-end gap-2.5">
          <span className="self-center rounded-full bg-muted px-2.5 py-0.5 text-[11.5px] text-muted-foreground">היום</span>
          {serverOff && <Card tone="warn">השרת של הבוט כבוי עכשיו. אפשר לשלוח בקשה, והיא תחכה ותתחיל כשהוא יעלה.</Card>}
          {chat && messages.length === 0 && (
            <div className="max-w-[84%] self-end rounded-2xl rounded-se-md border border-border bg-card px-3 py-2.5 text-sm leading-relaxed">
              היי! תכתוב במילים שלך מה לשנות באתר, ואני אבנה ואעלה את זה.
              <br /><span className="text-[13px] text-muted-foreground">למשל: "הסימנים במפה קטנים מדי", "תוסיף עמוד של ציוד מומלץ"</span>
            </div>
          )}
          {messages.map((m) => (
            <Bubble key={m.id} m={m}
              showChips={m === lastMsg && m.kind === "question" && status === "waiting_reply"}
              onChip={(c) => void send(c)}
              canUndo={m.kind === "done" && !!m.request_id && m.request_id === chat?.undoableRequestId && !undoing}
              onUndo={() => setConfirmUndo(true)} />
          ))}
          {chat?.active?.status === "queued" && !serverOff && !budgetBlocked && <Card tone="plain">הבקשה בתור, אתחיל בה בעוד רגע.</Card>}
          {budgetBlocked && <Card tone="warn">{`נגמר לי התקציב להיום. אפשר לשלוח, ואתחיל ${nextOpenText(budget?.next_open_at)}`}</Card>}
          {chat?.active?.status === "working" && <Progress chat={chat} nowMs={nowMs} />}
          <div ref={endRef} />
        </div>
      </div>

      <form className="flex-none border-t border-border bg-card px-2.5 pb-3.5 pt-2.5" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        {error && <div role="alert" className="mx-auto mb-2 max-w-2xl rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">{error}</div>}
        <div className="mx-auto flex max-w-2xl items-end gap-2">
          <textarea
            ref={taRef} value={text} onChange={(e) => setText(e.target.value)} rows={1} maxLength={2000}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send(text); } }}
            placeholder={status === "working" ? "אפשר לכתוב עוד בזמן שאני עובד" : status === "waiting_reply" ? "תשובה…" : "מה לשנות?"}
            aria-label="הודעה לבוט"
            className="max-h-[120px] min-h-10 min-w-0 flex-1 resize-none rounded-[20px] border border-border bg-background px-3.5 py-2 text-sm outline-none focus:border-primary"
          />
          <button type="submit" disabled={!text.trim() || sending} aria-label="שליחה"
            className="grid h-10 w-10 flex-none place-items-center rounded-full bg-primary text-primary-foreground disabled:bg-muted disabled:text-muted-foreground">
            <Send className="h-4 w-4 -scale-x-100" />
          </button>
        </div>
      </form>

      <AlertDialog open={confirmUndo} onOpenChange={setConfirmUndo}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>לבטל את השינוי?</AlertDialogTitle>
            <AlertDialogDescription>השינוי האחרון יבוטל, והאתר יחזור לגרסה הקודמת. זה לוקח בערך 2 דקות.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:flex-row-reverse sm:justify-start">
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => void undo()}>בטל את השינוי</AlertDialogAction>
            <AlertDialogCancel>השאר</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Card({ tone, children }: { tone: "warn" | "bad" | "ok" | "plain"; children: React.ReactNode }) {
  const cls = {
    warn: "border-amber-200 bg-amber-50 text-amber-950",
    bad: "border-red-200 bg-red-50 text-red-950",
    ok: "border-emerald-200 bg-emerald-50",
    plain: "border-border bg-card text-muted-foreground",
  }[tone];
  return <div className={`self-stretch rounded-2xl border px-3 py-2.5 text-[13.5px] leading-relaxed ${cls}`}>{children}</div>;
}

function Bubble({ m, showChips, onChip, canUndo, onUndo }: { m: ChatMessage; showChips: boolean; onChip: (c: string) => void; canUndo: boolean; onUndo: () => void }) {
  if (m.author === "user") {
    return (
      <div className="max-w-[84%] self-start whitespace-pre-line rounded-2xl rounded-ss-md bg-primary px-3 py-2 text-sm leading-snug text-primary-foreground">
        {m.text}<span className="mt-0.5 block text-[11px] opacity-70">{hhmm(m.created_at)}</span>
      </div>
    );
  }
  if (m.author === "system") {
    return <div className="self-center text-center text-xs text-muted-foreground">{m.text}</div>;
  }
  if (m.kind === "done") {
    return (
      <div className="flex flex-col gap-2 self-stretch rounded-2xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm">
        <div><b className="text-emerald-800">{`✓ מוכן, עלה לאתר (${hhmm(m.created_at)})`}</b><br /><span className="whitespace-pre-line">{m.text}</span></div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" className="bg-secondary text-secondary-foreground hover:bg-secondary/90" onClick={() => location.reload()}>↻ רענן את הדף</Button>
          {canUndo && <Button size="sm" variant="outline" onClick={onUndo}>בטל את השינוי</Button>}
        </div>
      </div>
    );
  }
  if (m.kind === "failed") return <Card tone="bad"><span className="whitespace-pre-line">{m.text}</span></Card>;
  if (m.kind === "budget") return <Card tone="warn">{m.text}</Card>;
  if (m.kind === "offline") return <Card tone="warn">{m.text}</Card>;
  return (
    <>
      <div className="max-w-[84%] self-end whitespace-pre-line rounded-2xl rounded-se-md border border-border bg-card px-3 py-2 text-sm leading-snug">
        {m.text}<span className="mt-0.5 block text-[11px] opacity-60">{hhmm(m.created_at)}</span>
      </div>
      {showChips && m.choices && m.choices.length > 0 && (
        <div className="flex flex-wrap justify-end gap-1.5">
          {m.choices.map((c) => (
            <button key={c} type="button" onClick={() => onChip(c)} className="min-h-9 rounded-full border border-primary bg-card px-3 text-[13px] text-primary hover:bg-accent">{c}</button>
          ))}
        </div>
      )}
    </>
  );
}

function Progress({ chat, nowMs }: { chat: Chat; nowMs: number }) {
  const r = chat.active!;
  const idx = Math.max(0, STEPS.findIndex((s) => s.key === r.step));
  const elapsed = r.started_at ? Math.max(0, Math.floor((nowMs - Date.parse(r.started_at)) / 1000)) : 0;
  const left = r.eta_minutes ? Math.max(1, Math.ceil(r.eta_minutes - elapsed / 60)) : null;
  return (
    <div className="self-stretch rounded-2xl border border-border bg-card px-3 py-2.5 text-[13px]">
      <div className="mb-2 flex items-center justify-between">
        <b className="text-[13.5px]">בעבודה</b>
        <span className="tabular-nums text-muted-foreground">{mmss(elapsed)}{left !== null && ` · נשארו כ־${left} דק׳`}</span>
      </div>
      <div className="flex gap-1" role="progressbar" aria-valuemin={0} aria-valuemax={STEPS.length} aria-valuenow={idx}>
        {STEPS.map((s, i) => (
          <i key={s.key} className={`h-1.5 flex-1 rounded-[3px] ${i < idx ? "bg-success" : i === idx ? "bg-primary" : "bg-muted"}`} />
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-muted-foreground">{STEPS.map((s) => <span key={s.key}>{s.label}</span>)}</div>
    </div>
  );
}
