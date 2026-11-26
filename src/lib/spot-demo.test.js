import { describe, it, expect } from "bun:test";
import { isUneditedDemoSpot } from "./spot-demo";

describe("demo warning visibility", () => {
  it("retains the warning for an untouched demo route", () => {
    expect(isUneditedDemoSpot({ id: "demo", name: "מסלול לדוגמה" }, { name: "מסלול לדוגמה", id: "demo" })).toBe(true);
  });
  it("removes the warning once demo content has been edited", () => {
    expect(isUneditedDemoSpot({ id: "demo", name: "שם שנערך" }, { id: "demo", name: "מסלול לדוגמה" })).toBe(false);
  });
  it("does not label a user-created route such as מערות גינתה as a demo", () => {
    expect(isUneditedDemoSpot({ id: "mearot-ginta", name: "מערות גינתה" }, undefined)).toBe(false);
  });
});