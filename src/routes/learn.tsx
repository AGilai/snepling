import { createFileRoute } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { BookOpen } from 'lucide-react';
import { SiteHeader } from '@/components/SiteHeader';
import { CourseVideo } from '@/components/CourseVideo';
import { listPublicCourses } from '@/lib/learning.functions';
const options = { queryKey: ['public-courses'], queryFn: () => listPublicCourses() };
export const Route = createFileRoute('/learn')({
  loader: ({ context }) => context.queryClient.ensureQueryData(options),
  head: () => ({ meta: [{ title: 'קורסים וסרטוני הדרכה – סנפלינג ישראל' }, { name: 'description', content: 'קורסים קצרים וסרטוני הסבר למטיילי סנפלינג.' }, { property: 'og:title', content: 'קורסים וסרטוני הדרכה – סנפלינג ישראל' }, { property: 'og:description', content: 'סרטונים וקורסים קצרים בנושא סנפלינג.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' }] }),
  errorComponent: () => <p role="alert" className="p-8">טעינת הקורסים נכשלה.</p>, component: Learn,
});
function Learn() {
  const { data: courses } = useSuspenseQuery(options);
  return <div className="min-h-screen bg-background"><SiteHeader /><main className="mx-auto max-w-5xl px-4 py-6"><h1 className="flex items-center gap-2 font-display text-3xl"><BookOpen />קורסים וסרטוני הדרכה</h1><p className="mt-3 border-s-4 border-warning ps-3 text-sm text-muted-foreground">סרטוני הסבר אינם תחליף להדרכה מעשית של מדריך מוסמך.</p>{!courses.length && <p className="py-10 text-muted-foreground">עדיין לא פורסמו קורסים או סרטונים.</p>}<div className="mt-6 space-y-10">{courses.map((c) => <section key={c.id} className="border-b border-border pb-8"><h2 className="font-display text-2xl">{c.title}</h2><p className="mt-2 whitespace-pre-line">{c.description}</p><div className="mt-4 grid gap-5 md:grid-cols-2">{c.lessons.map((l, i) => <article key={i} className="overflow-hidden rounded-lg border bg-card"><CourseVideo path={l.video_path} title={l.title} /><div className="p-4"><h3 className="text-lg font-bold">{i + 1}. {l.title}</h3><p className="mt-1 whitespace-pre-line text-muted-foreground">{l.description}</p></div></article>)}</div></section>)}</div></main></div>;
}
