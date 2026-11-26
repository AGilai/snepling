import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

/** Images stored in the private photo bucket are saved as "sp:<path>"; others are plain URLs. */
export const STORED_PREFIX = "sp:";

export function useImageUrl(src: string | null | undefined) {
  const stored = !!src && src.startsWith(STORED_PREFIX);
  const [url, setUrl] = useState<string | null>(src && !stored ? src : null);
  useEffect(() => {
    if (!src) return setUrl(null);
    if (!src.startsWith(STORED_PREFIX)) return setUrl(src);
    let alive = true;
    supabase.storage.from("spot-photos").createSignedUrl(src.slice(STORED_PREFIX.length), 3600).then(({ data }) => { if (alive) setUrl(data?.signedUrl ?? null); });
    return () => { alive = false; };
  }, [src]);
  return url;
}

export function StoredImage({ src, alt, className }: { src: string | null | undefined; alt: string; className?: string }) {
  const url = useImageUrl(src);
  return url ? <img src={url} alt={alt} className={className} loading="lazy" /> : <div className={`${className ?? ""} bg-muted`} aria-label={alt} />;
}

export function StoredVideo({ src, className }: { src: string; className?: string }) {
  const url = useImageUrl(src);
  return url ? <video src={url} controls playsInline preload="metadata" className={className} /> : <div className={`${className ?? ""} bg-muted`} aria-label="סרטון" />;
}
