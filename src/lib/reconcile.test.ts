import { describe, expect, it } from "vitest";
import { reconcile } from "./reconcile";

describe("reconcile", () => {
  it("returns the previous value when a fresh copy is equal", () => {
    const previous = { jobs: [{ id: 1, issue: null }], count: 1 };
    expect(reconcile(previous, structuredClone(previous))).toBe(previous);
  });

  it("replaces only the changed branch", () => {
    const previous = { jobs: [{ id: 1 }, { id: 2 }], models: [{ id: "a" }] };
    const next = { jobs: [{ id: 1 }, { id: 3 }], models: [{ id: "a" }] };
    const result = reconcile(previous, next);
    expect(result).toEqual(next);
    expect(result.models).toBe(previous.models);
    expect(result.jobs[0]).toBe(previous.jobs[0]);
    expect(result.jobs[1]).not.toBe(previous.jobs[1]);
  });

  it("notices removed items, removed keys, and changed kinds", () => {
    expect(reconcile([1, 2], [1])).toEqual([1]);
    const withKey: { a?: number; b?: number } = { a: 1, b: undefined };
    expect(Object.keys(reconcile(withKey, { a: 1 }))).toEqual(["a"]);
    expect(Object.keys(reconcile({ a: 1 } as typeof withKey, withKey))).toEqual(
      ["a", "b"],
    );
    expect(reconcile<unknown>({ a: 1 }, null)).toBeNull();
    expect(reconcile<unknown>([1], { 0: 1 })).toEqual({ 0: 1 });
  });
});
