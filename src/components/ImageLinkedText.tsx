import { useState } from "react";
import { ImageIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { StoredImage } from "@/components/StoredImage";
import { IMAGE_WORD, imageWordPositions, linkedImageAt, reconcileImageReferences, type ImageReference } from "@/lib/image-references";

export function ImageLinkedTextEditor({ value, onChange, references, onReferencesChange, images, multiline = false, ...props }: {
  value: string; onChange: (value: string) => void; references: ImageReference[];
  onReferencesChange: (refs: ImageReference[]) => void; images: string[]; multiline?: boolean;
  id?: string; "aria-label"?: string; placeholder?: string; className?: string; maxLength?: number; dir?: string;
}) {
  const [pending, setPending] = useState<number[]>([]);
  const active = pending[0];
  const choose = (image: string | null) => {
    if (active === undefined) return;
    onReferencesChange([...references.filter((r) => r.position !== active), { position: active, image }]);
    setPending((p) => p.slice(1));
  };
  const change = (next: string) => {
    const refs = reconcileImageReferences(value, next, references);
    onChange(next);
    onReferencesChange(refs);
    setPending(imageWordPositions(next).filter((position) => !refs.some((ref) => ref.position === position)));
  };
  return <div className="min-w-0">
    {multiline ? <textarea {...props} value={value} onChange={(e) => change(e.target.value)} /> : <Input {...props} value={value} onChange={(e) => change(e.target.value)} />}
    <div className="flex flex-wrap gap-1">
      {imageWordPositions(value).map((position, i) => <Button key={position} type="button" variant="ghost" size="sm" aria-label={`בחירת תמונה לאזכור ${i + 1}`} onClick={() => setPending([position])}><ImageIcon className="h-4 w-4" />תמונה {i + 1}{linkedImageAt(value, position, references, images) ? " · מקושרת" : " · ללא קישור"}</Button>)}
    </div>
    <Dialog open={active !== undefined} onOpenChange={(open) => { if (!open) choose(null); }}>
      <DialogContent dir="rtl" className="max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto">
        <DialogTitle className="pt-3">קישור לתמונה</DialogTitle>
        <DialogDescription>{active === undefined ? "" : value.slice(Math.max(0, active - 40), active + IMAGE_WORD.length + 40)}</DialogDescription>
        <div className="grid grid-cols-2 gap-3">
          {images.map((src, i) => <Button key={src} type="button" variant="outline" className="h-auto flex-col p-2" onClick={() => choose(src)} aria-label={`קישור לתמונה ${i + 1}`}><StoredImage src={src} alt={`תמונה ${i + 1}`} className="aspect-[4/3] w-full rounded object-cover" /><span>תמונה {i + 1}</span></Button>)}
        </div>
        {images.length === 0 && <p className="text-muted-foreground">עדיין אין תמונות במסלול.</p>}
        <Button type="button" variant="outline" onClick={() => choose(null)}>ללא תמונה</Button>
      </DialogContent>
    </Dialog>
  </div>;
}

export function ImageLinkedText({ text, references = [], images, offset = 0 }: { text: string; references?: ImageReference[]; images: string[]; offset?: number }) {
  const [selected, setSelected] = useState<string | null>(null);
  const nodes = [];
  let cursor = 0;
  for (const position of imageWordPositions(text)) {
    nodes.push(text.slice(cursor, position));
    const image = linkedImageAt(text, position, references.map((r) => ({ ...r, position: r.position - offset })), images);
    nodes.push(image ? <Button key={position} variant="link" className="inline h-auto min-h-0 whitespace-normal p-0 align-baseline text-inherit underline decoration-primary decoration-2 underline-offset-4" onClick={() => setSelected(image)} aria-label="פתיחת התמונה המקושרת">{IMAGE_WORD}</Button> : IMAGE_WORD);
    cursor = position + IMAGE_WORD.length;
  }
  nodes.push(text.slice(cursor));
  return <><span className="whitespace-pre-line">{nodes}</span><Dialog open={selected !== null} onOpenChange={(open) => { if (!open) setSelected(null); }}><DialogContent dir="rtl" className="max-h-[90dvh] w-[calc(100%-2rem)] max-w-4xl overflow-y-auto"><DialogTitle>תמונת המסלול</DialogTitle><DialogDescription className="sr-only">התמונה המקושרת בטקסט המסלול</DialogDescription><StoredImage src={selected} alt="תמונת המסלול המקושרת" className="max-h-[75dvh] w-full object-contain" /></DialogContent></Dialog></>;
}