import { describe, expect, it } from "vitest";
import { icns } from "../../scripts/icns.ts";

describe("icns", () => {
  it("writes a header with the total length, then each type with its length", () => {
    const a = Uint8Array.from([1, 2, 3]);
    const b = Uint8Array.from([4]);
    const file = icns([
      { type: "ic07", png: a },
      { type: "ic10", png: b },
    ]);
    expect(file.toString("latin1", 0, 4)).toBe("icns");
    expect(file.readUInt32BE(4)).toBe(file.length);
    expect(file.toString("latin1", 8, 12)).toBe("ic07");
    expect(file.readUInt32BE(12)).toBe(8 + a.length);
    expect([...file.subarray(16, 19)]).toEqual([1, 2, 3]);
    expect(file.toString("latin1", 19, 23)).toBe("ic10");
    expect(file.readUInt32BE(23)).toBe(8 + b.length);
  });

  it("refuses a type that isn't four characters", () => {
    expect(() => icns([{ type: "ic1", png: new Uint8Array() }])).toThrow(/four characters/);
  });
});
