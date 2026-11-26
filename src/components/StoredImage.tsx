import { useEffect, useState } from "react";
import { readUrl } from "@/lib/client-media";

/** Images stored in the private photo bucket are saved as "sp:<path>"; others are plain URLs. */
export const STORED_PREFIX = "sp:";

export function useImageUrl(src: string | null | undefined) {
  const stored = !!src && src.startsWith(STORED_PREFIX);
  const [url, setUrl] = useState<string | null>(src && !stored ? src : null);
  useEffect(() => {
    if (!src) return setUrl(null);
    if (!src.startsWith(STORED_PREFIX)) return setUrl(src);
    let alive = true;
    readUrl("spot-photos", src.slice(STORED_PREFIX.length)).then((u) => { if (alive) setUrl(u); });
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
