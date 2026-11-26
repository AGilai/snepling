import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Check, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { listContactMessages, updateContactMessage } from "@/lib/contact.functions";

export const Route = createFileRoute("/_authenticated/admin/messages")({head: () => ({ meta: [{"title": "פניות מבקרים – סנפלינג ישראל"}, {"name": "description", "content": "צפייה וטיפול בפניות לצוות האתר."}, {"property": "og:title", "content": "פניות מבקרים – סנפלינג ישראל"}, {"property": "og:description", "content": "צפייה וטיפול בפניות לצוות האתר."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }), 
  loader: () => listContactMessages(),
  component: Messages,
});

function Messages() {
  const initial = Route.useLoaderData();
  const [items, setItems] = useState(initial);
  const update = useServerFn(updateContactMessage);
  async function act(id: string, action: "handled" | "delete") {
    if (action === "delete" && !confirm("למחוק את הפנייה?")) return;
    try {
      await update({ data: { id, action } });
      setItems((l) => (action === "delete" ? l.filter((x) => x.id !== id) : l.map((x) => (x.id === id ? { ...x, handled: true } : x))));
    } catch (e) { alert(e instanceof Error ? e.message : "הפעולה נכשלה."); }
  }
  return (
    <>
      <h2 className="mb-4 font-display text-3xl">פניות מבקרים</h2>
      {items.length === 0 && <p className="rounded-lg border bg-card p-4 text-muted-foreground">אין פניות עדיין.</p>}
      <ul className="space-y-3">
        {items.map((m) => (
          <li key={m.id} className={`rounded-lg border-2 bg-card p-3 ${m.handled ? "opacity-60" : "border-primary"}`}>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <b>{m.name}</b><a href={`mailto:${m.email}`} dir="ltr" className="text-primary underline">{m.email}</a>
              <span className="text-muted-foreground">{new Date(m.created_at).toLocaleString("he-IL")}</span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-bold">{m.handled ? "טופל" : "חדש"}</span>
            </div>
            <p className="mt-2 whitespace-pre-line">{m.message}</p>
            <div className="mt-3 flex gap-2">
              {!m.handled && <Button size="sm" onClick={() => act(m.id, "handled")}><Check />סימון כטופל</Button>}
              <Button size="sm" variant="destructive" onClick={() => act(m.id, "delete")}><Trash2 />מחיקה</Button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
