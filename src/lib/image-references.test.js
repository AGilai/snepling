import { describe, it, expect } from "bun:test";
import { imageWordPositions, reconcileImageReferences, linkedImageAt, trimImageReferences, normalizeGearReferences } from "./image-references";

describe("links from תמונה to uploaded images", () => {
  it("finds every occurrence, including repeated mentions", () => {
    expect(imageWordPositions("תמונה ואז תמונה")).toEqual([0, 10]);
  });
  it("links each mention to a specific image independently", () => {
    const refs = [{ position: 0, image: "sp:a.jpg" }, { position: 10, image: "sp:b.jpg" }];
    expect(linkedImageAt("תמונה ואז תמונה", 10, refs, ["sp:a.jpg", "sp:b.jpg"])).toBe("sp:b.jpg");
  });
  it("allows a mention without an image", () => {
    expect(linkedImageAt("תמונה", 0, [{ position: 0, image: null }], ["sp:a.jpg"])).toBeNull();
  });
  it("preserves the chosen image when text is inserted before its word", () => {
    expect(reconcileImageReferences("תמונה", "ראו תמונה", [{ position: 0, image: "sp:a.jpg" }])).toEqual([{ position: 4, image: "sp:a.jpg" }]);
  });
  it("does not transfer a deleted mention's link to the remaining mention", () => {
    expect(reconcileImageReferences("תמונה ואז תמונה", "תמונה", [{ position: 0, image: "sp:a.jpg" }, { position: 10, image: "sp:b.jpg" }])).toEqual([{ position: 0, image: "sp:a.jpg" }]);
  });
  it("never links to an image removed from the route", () => {
    expect(linkedImageAt("תמונה", 0, [{ position: 0, image: "sp:a.jpg" }], [])).toBeNull();
  });
  it("keeps links when saving removes surrounding whitespace", () => {
    expect(trimImageReferences("  תמונה  ", [{ position: 2, image: "sp:a.jpg" }])).toEqual([{ position: 0, image: "sp:a.jpg" }]);
  });
  it("keeps gear links when saving trims lines and removes empty items", () => {
    expect(normalizeGearReferences(" \n  תמונה  \n\n תמונה ", [{ position: 4, image: "sp:a.jpg" }, { position: 14, image: "sp:b.jpg" }])).toEqual([{ position: 0, image: "sp:a.jpg" }, { position: 6, image: "sp:b.jpg" }]);
  });
});