import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { RefreshCw } from 'lucide-react';
export function CourseVideo({ path, title }: { path: string; title: string }) {
  const [url, setUrl] = useState(''); const [error, setError] = useState(''); const [retry, setRetry] = useState(0);
  useEffect(() => {
    let alive = true; setUrl(''); setError('');
    const load = async () => { const { data, error: err } = await supabase.storage.from('learning-videos').createSignedUrl(path, 3600); if (!alive) return; if (err || !data) setError('לא ניתן לטעון את הסרטון.'); else setUrl(data.signedUrl); };
    void load(); const interval = setInterval(load, 3000000); return () => { alive = false; clearInterval(interval); };
  }, [path, retry]);
  return <div className="aspect-video w-full bg-muted">{url ? <video className="h-full w-full bg-foreground" src={url} controls preload="metadata" aria-label={title} onError={() => setError('לא ניתן להפעיל את הסרטון.')} /> : <p role="status" className="p-4">{error || 'טוען סרטון…'}</p>}{error && <Button variant="outline" onClick={() => setRetry((r) => r + 1)}><RefreshCw />ניסיון נוסף</Button>}</div>;
}
