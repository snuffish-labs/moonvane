import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Work around expo/expo#52754: Swift 6.2 (Xcode 26.2/26.3) rejects capturing
// `nonisolated(unsafe) let slot` inside `JavaScriptActor.assumeIsolated`.
const BEFORE = `    nonisolated(unsafe) let slot = buffer.baseAddress!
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
    body(slot.pointee)`;

const AFTER = `    let slot = UncheckedSendable(buffer.baseAddress!)
    expo.emplaceUndefined(slot.value)
    defer {
      expo.destroyValues(slot.value, 1)
    }
    // The runtime can't be deallocated during a call on its JavaScript thread, so it's borrowed without
    // a retain.
    try runtime._withUnsafeGuaranteedRef { runtime in
      try JavaScriptActor.assumeIsolated {
        try encode(JavaScriptValue.Slot(slot.value), runtime)
      }
    }
    body(slot.value.pointee)`;

/** @param {string} source */
export function patchExpoJsiSource(source) {
  return source.includes(BEFORE) ? source.replace(BEFORE, AFTER) : source;
}

const TARGET = resolve(
  fileURLToPath(new URL("..", import.meta.url)),
  "node_modules/expo-modules-jsi/apple/Sources/ExpoModulesJSI/Runtime/Values/JavaScriptObject.swift",
);

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && existsSync(TARGET)) {
  const before = readFileSync(TARGET, "utf8");
  const after = patchExpoJsiSource(before);
  if (after !== before) writeFileSync(TARGET, after);
}
