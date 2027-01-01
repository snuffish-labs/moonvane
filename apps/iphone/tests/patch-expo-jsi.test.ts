import { describe, expect, it } from "vitest";
import { patchExpoJsiSource } from "../scripts/patch-expo-jsi.mjs";

const UPSTREAM = `  try withUnsafeTemporaryAllocation(of: facebook.jsi.Value.self, capacity: 1) { buffer in
    // The isolated closure below runs synchronously on this thread.
    nonisolated(unsafe) let slot = buffer.baseAddress!
    expo.emplaceUndefined(slot)
    defer {
      expo.destroyValues(slot, 1)
    }
    // The runtime can't be deallocated during a call on its JavaScript thread, so it's borrowed without
    // a retain.
    try runtime._withUnsafeGuaranteedRef { runtime in
      try JavaScriptActor.assumeIsolated {
        try encode(JavaScriptValue.Slot(slot), runtime)
      }
    }
    body(slot.pointee)
  }`;

describe("patchExpoJsiSource", () => {
  it("wraps slot in UncheckedSendable so Swift 6.2 compiles JavaScriptObject.swift", () => {
    const patched = patchExpoJsiSource(UPSTREAM);
    expect(patched).toContain("let slot = UncheckedSendable(buffer.baseAddress!)");
    expect(patched).toContain("try encode(JavaScriptValue.Slot(slot.value), runtime)");
    expect(patched).not.toContain("nonisolated(unsafe) let slot");
    expect(patchExpoJsiSource(patched)).toBe(patched);
  });

  it("leaves already-fixed or unrelated source untouched", () => {
    const other = "let slot = UncheckedSendable(buffer.baseAddress!)";
    expect(patchExpoJsiSource(other)).toBe(other);
  });
});
