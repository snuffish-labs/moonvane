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

  // As Electron gives them: a role's key in its own words and order, the others as MoonVane wrote them.
  const MENU: Partial<Record<NodeJS.Platform, string[]>> = {
    darwin: ["Command+Alt+H", "Alt+Command+I", "Control+Command+F", "CommandOrControl+Shift+F", "CommandOrControl+,"],
    linux: ["Ctrl+Shift+I", "F11", "CommandOrControl+Shift+F", "CommandOrControl+,"],
  };

  const press = (key: string, held: Partial<Input>, platform: NodeJS.Platform = "darwin") =>
    windowKey(input(key, held), platform, MENU[platform] ?? []);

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
    expect(press(",", { control: true }, "linux")).toBeNull();
  });

  it("leaves the menu a role's key, however Electron writes it", () => {
    // Hide others, the developer tools and full screen on a Mac.
    expect(press("˙", { meta: true, alt: true, code: "KeyH" })).toBeNull();
    expect(press("ˆ", { meta: true, alt: true, code: "KeyI" })).toBeNull();
    expect(press("f", { meta: true, control: true })).toBeNull();
    expect(press("I", { control: true, shift: true }, "linux")).toBeNull();
    for (const platform of ["darwin", "linux"] as const) {
      const main = platform === "darwin" ? { meta: true } : { control: true };
      expect(windowKey(input("R", { ...main, shift: true }), platform, ["Shift+CmdOrCtrl+R"])).toBeNull();
      expect(windowKey(input("r", main), platform, ["cmdorctrl+r"])).toBeNull();
    }
  });

  it("gives the window a key the menu has with other keys held", () => {
    // ⌘F is the window's Find, though the menu has ⌃⌘F; ⌥⌘H is no menu's key off the Mac.
    expect(press("f", { meta: true })).toMatchObject({ keyCode: "f", modifiers: ["meta"] });
    expect(press("i", { meta: true })).toMatchObject({ keyCode: "i", modifiers: ["meta"] });
    expect(press("h", { control: true, alt: true, code: "KeyH" }, "linux")).toMatchObject({
      keyCode: "H",
      modifiers: ["control", "alt"],
    });
  });

  it("hands on every key held, so the window gets no other key than the one pressed", () => {
    expect(press("k", { meta: true, control: true })).toMatchObject({ keyCode: "k", modifiers: ["meta", "control"] });
    expect(press("k", { control: true, meta: true }, "linux")).toMatchObject({
      keyCode: "k",
      modifiers: ["meta", "control"],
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
