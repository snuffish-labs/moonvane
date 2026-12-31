import { describe, expect, it } from "vitest";
import { pageAt, readAddress, staysInside } from "../src/address";

const HOST = "studio-mac.example.ts.net";

describe("readAddress", () => {
  it("takes the computer and the code from the QR code in Settings › Phone, and opens the page with both", () => {
    const read = readAddress(`https://${HOST}/#7QK4-M2XD`);
    expect(read).toEqual({ host: HOST, code: "7QK4-M2XD" });
    expect(read && pageAt(read)).toBe(`https://${HOST}/#7QK4-M2XD`);
  });

  it("takes an address typed without https, and with spaces around it", () => {
    expect(readAddress(` ${HOST} `)).toEqual({ host: HOST, code: null });
  });

  it.each([
    ["another site", "https://example.com/#7QK4-M2XD"],
    ["a name that only begins like one", "https://studio-mac.example.ts.net.evil.com/"],
    ["no encryption", `http://${HOST}/#7QK4-M2XD`],
    ["another port", `https://${HOST}:8443/`],
    ["something else than an address", "WIFI:S:Home;T:WPA;P:secret;;"],
    ["nothing", ""],
  ])("refuses %s", (_, text) => {
    expect(readAddress(text)).toBeNull();
  });
});

describe("staysInside", () => {
  it("keeps only the paired computer's own pages in the app", () => {
    expect(staysInside(`https://${HOST}/?session=a`, HOST)).toBe(true);
    expect(staysInside("https://other-mac.example.ts.net/", HOST)).toBe(false);
    expect(staysInside("https://github.com/snuffish-labs/moonvane", HOST)).toBe(false);
    expect(staysInside("about:blank", HOST)).toBe(false);
  });
});
