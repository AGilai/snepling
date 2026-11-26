import { createFileRoute } from '@tanstack/react-router';
import { useServerFn } from "@tanstack/react-start";
import { Checkbox } from "@/components/ui/checkbox";
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Users, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { listMembers, setEditorRole } from '@/lib/members.functions';
const options = (page: number) => ({ queryKey: ['admin-members', page], queryFn: () => listMembers({ data: { page } }) });
export const Route = createFileRoute('/_authenticated/admin/members')({
  loader: ({ context }) => context.queryClient.ensureQueryData(options(1)),
  head: () => ({ meta: [{ title: 'נרשמים באתר – ניהול סנפלינג ישראל' }, { name: 'description', content: 'רשימת נרשמים מאובטחת למנהל האתר.' }, { property: 'og:title', content: 'נרשמים באתר – ניהול סנפלינג ישראל' }, { property: 'og:description', content: 'ניהול נרשמים בסנפלינג ישראל.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' }] }), component: Members,
});
function Members() {
  const [page, setPage] = useState(1); const { data, isPending, error } = useQuery(options(page));
  const update = useServerFn(setEditorRole); const qc = useQueryClient(); const [busy, setBusy] = useState(false); const [message, setMessage] = useState("");
  async function change(userId: string, enabled: boolean) { setBusy(true); setMessage(""); try { await update({ data: { userId, enabled } }); await qc.invalidateQueries({ queryKey: ["admin-members"] }); setMessage("ההרשאה עודכנה."); } catch { setMessage("עדכון ההרשאה נכשל."); } finally { setBusy(false); } }
  return <><h2 className="flex items-center gap-2 font-display text-3xl"><Users />נרשמים באתר</h2>{message && <p role="status" className="mt-4">{message}</p>}{error && <p role="alert" className="mt-4 text-destructive">טעינת הנרשמים נכשלה.</p>}<p className="my-4 font-bold">{data ? `${data.total} נרשמים` : 'טוען…'}</p><div className="overflow-x-auto"><table className="w-full text-start text-sm"><thead className="bg-muted"><tr>{['שם משתמש', 'דוא״ל', 'תאריך הרשמה', 'אימות דוא״ל', 'כניסה אחרונה', 'עריכת נחלים בלבד'].map((t) => <th key={t} className="p-3 text-start">{t}</th>)}</tr></thead><tbody>{data?.users.map((u) => <tr key={u.id} className="border-b"><td className="p-3">{u.username || 'ללא שם'}</td><td className="p-3" dir="ltr">{u.email}</td><td className="p-3 whitespace-nowrap">{new Date(u.created_at).toLocaleDateString('he-IL')}</td><td className="p-3">{u.confirmed ? 'מאומת' : 'ממתין לאימות'}</td><td className="p-3 whitespace-nowrap">{u.last_sign_in_at ? new Date(u.last_sign_in_at).toLocaleDateString('he-IL') : 'טרם התחבר'}</td><td className="p-3">{u.isAdmin ? "מנהל" : <Checkbox aria-label={`עורך נחלים ${u.username || u.email}`} checked={u.isEditor} disabled={busy} onCheckedChange={(v) => void change(u.id, v === true)} />}</td></tr>)}</tbody></table></div>{data?.users.length === 0 && <p className="py-6">אין נרשמים.</p>}<div className="mt-4 flex items-center gap-3"><Button variant="outline" disabled={page === 1 || isPending} onClick={() => setPage((p) => p - 1)}><ChevronRight />הקודם</Button><span>עמוד {page}</span><Button variant="outline" disabled={isPending || !data || page * 50 >= data.total} onClick={() => setPage((p) => p + 1)}>הבא<ChevronLeft /></Button></div></>;
}
