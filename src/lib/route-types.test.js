import { describe, it, expect } from "bun:test";
import { routeTypeSchema, fieldsForRouteType } from "../data/route-types";

describe("route classification", () => {
  it("accepts a stream classification", () => {
    expect(routeTypeSchema.parse("נחל")).toBe("נחל");
  });
  it("accepts a cliff classification", () => {
    expect(routeTypeSchema.parse("מצוק")).toBe("מצוק");
  });
  it("rejects unsupported classifications", () => {
    expect(routeTypeSchema.safeParse("invalid").success).toBe(false);
  });
  it("hides waterfall, water and rope fields for caves", () => {
    expect(fieldsForRouteType("מערה")).toEqual({ waterfalls: false, water: false, rope: false });
  });
  it("shows all fields for streams", () => {
    expect(fieldsForRouteType("נחל")).toEqual({ waterfalls: true, water: true, rope: true });
  });
});