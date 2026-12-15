import { describe, expect, it } from "vitest";
import {
  onWindowClose,
  opensExternally,
  PAGE_URL,
  pageFile,
  shouldNotify,
  staysInWindow,
  vcArgs,
  vcBin,
  vcUrlFrom,
} from "../src/shell.js";

describe("shell.ts", () => {
  it("finds vc's URL line once it is complete, loopback only", () => {
    expect(vcUrlFrom("Visual Companion: http://127.0.0.1:5173")).toBeNull();
    expect(vcUrlFrom("Warning: x\nVisual Companion: http://127.0.0.1:5173/\nOpen the URL")).toBe(
      "http://127.0.0.1:5173/",
    );
    expect(vcUrlFrom("Visual Companion: http://evil.example:80/\n")).toBeNull();
    expect(vcUrlFrom("Visual Companion: http://127.0.0.1:99999/\n")).toBeNull();
  });

  it("finds vc in VC_HOME, else in a packaged app's resources, else in this repository's packages/vc", () => {
    expect(vcBin("/p/kladler", {}, null)).toBe("/p/kladler/packages/vc/bin/vc");
    expect(vcBin("/p/kladler", {}, "/Applications/Klådler.app/Contents/Resources")).toBe(
      "/Applications/Klådler.app/Contents/Resources/vc/bin/vc",
    );
    expect(vcBin("/p/kladler", { VC_HOME: "/opt/vc" }, "/r")).toBe("/opt/vc/bin/vc");
  });

  it("always passes --no-open, once", () => {
    expect(vcArgs()).toEqual(["--no-open"]);
    expect(vcArgs(["--continue", "--no-open"])).toEqual(["--no-open", "--continue"]);
  });

  it("keeps only vc's origin in the window and hands http(s) links out", () => {
    const app = "http://127.0.0.1:5173/";
    expect(staysInWindow("http://127.0.0.1:5173/?x=1", app)).toBe(true);
    expect(staysInWindow("http://127.0.0.1:5174/", app)).toBe(false);
    expect(staysInWindow("not a url", app)).toBe(false);
    expect(staysInWindow("app://kladler/?x=1", PAGE_URL)).toBe(true);
    // Node gives both of these the origin "null": comparing origins would let them in.
    expect(staysInWindow("app://evil/", PAGE_URL)).toBe(false);
    expect(staysInWindow("foo://kladler/", PAGE_URL)).toBe(false);
    expect(opensExternally("https://example.com/")).toBe(true);
    expect(opensExternally("file:///etc/passwd")).toBe(false);
    expect(opensExternally("javascript:alert(1)")).toBe(false);
  });

  it("serves only vc's built page and its assets on the page's origin", () => {
    expect(pageFile("/w", "app://kladler/")).toEqual({ path: "/w/index.html", type: "text/html; charset=utf-8" });
    expect(pageFile("/w", "app://kladler/assets/index-1.js")).toEqual({
      path: "/w/assets/index-1.js",
      type: "text/javascript; charset=utf-8",
    });
    expect(pageFile("/w", "app://kladler/assets/f.woff2?v=1")?.path).toBe("/w/assets/f.woff2");
    expect(pageFile("/w", "app://kladler/assets/../../etc/passwd")).toBeNull();
    expect(pageFile("/w", "app://kladler/assets/%2e%2e%2fsecret.js")).toBeNull();
    expect(pageFile("/w", "app://kladler/assets/.hidden.js")).toBeNull();
    expect(pageFile("/w", "app://kladler/assets/x.map")).toBeNull();
    expect(pageFile("/w", "app://kladler/index.html")).toBeNull();
    expect(pageFile("/w", "app://other/")).toBeNull();
  });

  it("notifies unless the window is shown, restored and focused", () => {
    expect(shouldNotify({ visible: true, minimized: false, focused: true })).toBe(false);
    expect(shouldNotify({ visible: true, minimized: true, focused: false })).toBe(true);
    expect(shouldNotify({ visible: false, minimized: false, focused: false })).toBe(true);
    expect(shouldNotify({ visible: true, minimized: false, focused: false })).toBe(true);
  });

  it("closing hides on macOS until the app quits, and quits elsewhere", () => {
    expect(onWindowClose("darwin", false)).toBe("hide");
    expect(onWindowClose("darwin", true)).toBe("quit");
    expect(onWindowClose("win32", false)).toBe("quit");
    expect(onWindowClose("linux", false)).toBe("quit");
  });
});
