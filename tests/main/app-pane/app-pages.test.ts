import type { Input } from "electron";
import { describe, expect, it } from "vitest";
import { localAddress, windowKey } from "../../../src/main/app-pane/app-pages.js";
import { placeOf } from "../../../src/main/app-pane/serve-app.js";

describe("localAddress", () => {
  it("takes an address on this computer, with or without http://", () => {
    expect(localAddress(" localhost:5173/cart ")).toBe("http://localhost:5173/cart");
    expect(localAddress("https://app.localhost:8443")).toBe("https://app.localhost:8443/");
  });

  it.each(["example.com", "https://example.com", "http://localhost@example.com", "192.168.1.4:3000"])(
    "refuses %s, which is another computer's",
    (said) => expect(() => localAddress(said)).toThrow("only addresses on this computer"),
  );

  it.each(["file:///etc/passwd", "app://kladler/", "http://"])("refuses %s, which is no web address", (said) =>
    expect(() => localAddress(said)).toThrow("is no address"),
  );
});

describe("windowKey", () => {
  const input = (key: string, held: Partial<Input> = {}) =>
    ({ type: "keyDown", key, control: false, meta: false, shift: false, alt: false, ...held }) as Input;

  const press = (key: string, held: Partial<Input>, platform: NodeJS.Platform = "darwin") =>
    windowKey(input(key, held), platform, ["CommandOrControl+Shift+F", "CommandOrControl+,"]);

  it("gives the window a key with the platform's main modifier", () => {
    expect(press("L", { meta: true, shift: true })).toEqual({
      type: "keyDown",
      keyCode: "L",
      modifiers: ["meta", "shift"],
    });
    expect(press("k", { control: true }, "linux")).toMatchObject({ keyCode: "k", modifiers: ["control"] });
    // History's key: the Mac's menu has no Hide on it any more.
    expect(press("h", { meta: true })).toMatchObject({ keyCode: "h", modifiers: ["meta"] });
    expect(press("h", { control: true }, "linux")).toMatchObject({ keyCode: "h", modifiers: ["control"] });
  });

  it("goes by the key itself with ⌥, which types another letter on a Mac", () => {
    expect(press("∆", { meta: true, alt: true, code: "KeyJ" })).toMatchObject({
      keyCode: "J",
      modifiers: ["meta", "alt"],
    });
  });

  it("leaves the page what it types and edits with", () => {
    expect(press("k", {})).toBeNull();
    expect(press("k", { control: true })).toBeNull();
    expect(press("v", { meta: true })).toBeNull();
    expect(press("ArrowLeft", { meta: true })).toBeNull();
  });

  it("leaves the app's menu its keys, which it gets only when nothing else takes them", () => {
    expect(press("q", { meta: true })).toBeNull();
    expect(press("F", { meta: true, shift: true })).toBeNull();
    expect(press(",", { meta: true })).toBeNull();
    // Hide others stays the Mac menu's, now that ⌘H alone is the window's; elsewhere no menu has it.
    expect(press("˙", { meta: true, alt: true, code: "KeyH" })).toBeNull();
    expect(press("h", { control: true, alt: true, code: "KeyH" }, "linux")).toMatchObject({
      keyCode: "H",
      modifiers: ["control", "alt"],
    });
  });
});

it("takes a place only as numbers with a size", () => {
  const place = { x: 0, y: 40, width: 400, height: 300 };
  expect(placeOf(place)).toEqual(place);
  expect(placeOf(null)).toBeNull();
  for (const wrong of [{ ...place, width: 0 }, { ...place, x: "0" }, { ...place, height: Number.NaN }, undefined]) {
    expect(() => placeOf(wrong)).toThrow("no place");
  }
});
