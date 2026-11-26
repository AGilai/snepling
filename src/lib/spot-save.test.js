import { describe, it, expect } from "bun:test";
import { assertNewSpotId, validateSpotVideo, SPOT_VIDEO_MAX_BYTES } from "./spot-save";

describe("spot creation safety", () => {
  it("rejects an existing address instead of overwriting it", () => {
    expect(() => assertNewSpotId("nahal-darga", ["nahal-darga"])).toThrow();
  });
  it("allows a different address even when the Hebrew name is the same", () => {
    expect(() => assertNewSpotId("nahal-darga-2", ["nahal-darga"])).not.toThrow();
  });
});
describe("spot videos", () => {
  it("accepts an MP4 within the current bucket limit", () => {
    expect(() => validateSpotVideo({ name: "route.mp4", type: "video/mp4", size: SPOT_VIDEO_MAX_BYTES })).not.toThrow();
  });
  it("accepts videos larger than the old 8MB limit", () => {
    expect(() => validateSpotVideo({ name: "route.mp4", type: "video/mp4", size: 10 * 1024 * 1024 })).not.toThrow();
  });
  it("enforces the approved 100MB bucket limit", () => {
    expect(SPOT_VIDEO_MAX_BYTES).toBe(104857600);
    expect(() => validateSpotVideo({ name: "route.mp4", type: "video/mp4", size: 104857601 })).toThrow();
  });
  it("rejects a format that is not supported for browser playback", () => {
    expect(() => validateSpotVideo({ name: "route.mov", type: "video/quicktime", size: 1000 })).toThrow();
  });
});