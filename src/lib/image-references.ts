import { z } from "zod";
import type { Spot } from "@/data/spots";

export const IMAGE_WORD = "תמונה";
export const imageReferenceSchema = z.object({ position: z.number().int().min(0), image: z.string().max(1000).nullable() });
export type ImageReference = z.infer<typeof imageReferenceSchema>;
export type ImageReferences = Record<string, ImageReference[]>;

export function spotTextFields(spot: Spot): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [key, value] of Object.entries(spot)) if (typeof value === "string") fields[key] = value;
  fields["gear"] = spot.gear.join("\n");
  if (spot.extraParking) fields["extraParking.label"] = spot.extraParking.label;
  spot.waterfalls.forEach((waterfall, i) => {
    for (const [key, value] of Object.entries(waterfall)) if (typeof value === "string") fields[`waterfalls.${i}.${key}`] = value;
  });
  return fields;
}

export function imageWordPositions(text: string): number[] {
  return Array.from(text.matchAll(/תמונה/g), (match) => match.index);
}

// Preserve references outside the edited range; never attach a removed word's image to another word.
export function reconcileImageReferences(before: string, after: string, refs: readonly ImageReference[]): ImageReference[] {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = before.length;
  let nextEnd = after.length;
  while (end > start && nextEnd > start && before[end - 1] === after[nextEnd - 1]) { end--; nextEnd--; }
  const delta = after.length - before.length;
  return refs.flatMap((ref) => {
    const position = ref.position + (ref.position >= end ? delta : 0);
    if (ref.position < end && ref.position + IMAGE_WORD.length > start) return [];
    return after.slice(position, position + IMAGE_WORD.length) === IMAGE_WORD ? [{ ...ref, position }] : [];
  });
}

export function linkedImageAt(text: string, position: number, refs: readonly ImageReference[], images: readonly string[]) {
  const image = refs.find((ref) => ref.position === position)?.image;
  return text.slice(position, position + IMAGE_WORD.length) === IMAGE_WORD && image && images.includes(image) ? image : null;
}

export function trimImageReferences(before: string, refs: readonly ImageReference[]): ImageReference[] {
  const shift = before.length - before.trimStart().length;
  const after = before.trim();
  return refs.flatMap((ref) => {
    const position = ref.position - shift;
    return position >= 0 && after.slice(position, position + IMAGE_WORD.length) === IMAGE_WORD ? [{ ...ref, position }] : [];
  });
}

export function normalizeGearReferences(text: string, refs: readonly ImageReference[]): ImageReference[] {
  let oldOffset = 0;
  let newOffset = 0;
  const result: ImageReference[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed) {
      const localRefs = refs.filter((ref) => ref.position >= oldOffset && ref.position < oldOffset + line.length).map((ref) => ({ ...ref, position: ref.position - oldOffset }));
      result.push(...trimImageReferences(line, localRefs).map((ref) => ({ ...ref, position: ref.position + newOffset })));
      newOffset += trimmed.length + 1;
    }
    oldOffset += line.length + 1;
  }
  return result;
}
/** Reconciles a spot's imageReferences against the schema-trimmed text. `raw` is the input before parsing, `parsed` the schema output. */
export function reconcileSpotImageReferences<T extends { imageReferences?: Record<string, ImageReference[]> | undefined }>(raw: Spot, parsed: T): T {
  if (!parsed.imageReferences) return parsed;
  const before = spotTextFields(raw);
  const after = spotTextFields(parsed as unknown as Spot);
  const imageReferences = Object.fromEntries(Object.entries(parsed.imageReferences).filter(([key]) => key in after).map(([key, refs]) => [key, reconcileImageReferences(before[key] ?? "", after[key] ?? "", refs)]));
  return { ...parsed, imageReferences };
}
