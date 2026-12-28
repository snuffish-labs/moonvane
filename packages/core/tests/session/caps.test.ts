import { describe, expect, it } from "vitest";
import { checkImages, checkMessage, SESSION_CAPS } from "../../src/session/caps.js";

const png = (data = "iVBORw0KGgo=") => ({ mimeType: "image/png", data });
/** Valid base64 of `chars` characters. */
const base64 = (chars: number) => "A".repeat(chars);

describe("checkImages", () => {
  it("takes no images as none, and passes each kind the API reads through as just its type and data", () => {
    expect(checkImages(undefined)).toEqual({ ok: true, value: [] });
    const images = ["image/png", "image/jpeg", "image/gif", "image/webp"].map((mimeType) => ({
      mimeType,
      data: "R0lGODlhAQABAAAAACw=",
      name: "paste.png",
    }));
    expect(checkImages(images)).toEqual({
      ok: true,
      value: images.map(({ mimeType, data }) => ({ mimeType, data })),
    });
  });

  it("refuses images that aren't a list", () => {
    for (const raw of [null, "iVBORw0KGgo=", png(), { 0: png(), length: 1 }]) {
      expect(checkImages(raw)).toEqual({ ok: false, error: "images must be a list" });
    }
  });

  it("refuses more images than one message may carry", () => {
    const many = Array.from({ length: SESSION_CAPS.images + 1 }, () => png());
    expect(checkImages(many)).toEqual({ ok: false, error: `at most ${SESSION_CAPS.images} images per message` });
    expect(checkImages(many.slice(1)).ok).toBe(true);
  });

  it("refuses a malformed image and names which one", () => {
    for (const bad of [null, "iVBORw0KGgo=", [png()], { mimeType: "image/png" }, { mimeType: 1, data: "QQ==" }]) {
      expect(checkImages([png(), bad])).toEqual({ ok: false, error: "image 2 is malformed" });
    }
  });

  it("refuses a type the API can't read", () => {
    for (const mimeType of ["image/svg+xml", "image/tiff", "text/plain", "IMAGE/PNG"]) {
      expect(checkImages([{ mimeType, data: "QQ==" }])).toEqual({
        ok: false,
        error: "image 1 must be PNG, JPEG, GIF or WebP",
      });
    }
  });

  it("refuses one image over its size, and takes one at it", () => {
    expect(checkImages([png(), png(base64(SESSION_CAPS.imageChars + 1))])).toEqual({
      ok: false,
      error: "image 2 is too large",
    });
    expect(checkImages([png(base64(SESSION_CAPS.imageChars))]).ok).toBe(true);
  });

  it("refuses data that isn't base64", () => {
    for (const data of ["", "not base64!", "QQ==\n", "QQ===", "data:image/png;base64,QQ=="]) {
      expect(checkImages([png(data)])).toEqual({ ok: false, error: "image 1 is not valid base64" });
    }
  });

  it("refuses images each small enough but too large together, and takes them at the total", () => {
    const half = Math.floor(SESSION_CAPS.imagesTotalChars / 2);
    expect(checkImages([png(base64(half)), png(base64(half + 1))])).toEqual({
      ok: false,
      error: "the images are too large together",
    });
    expect(checkImages([png(base64(half)), png(base64(SESSION_CAPS.imagesTotalChars - half))]).ok).toBe(true);
  });
});

describe("checkMessage", () => {
  it("passes text as it was typed", () => {
    expect(checkMessage("  fix the export button\n")).toEqual({ ok: true, value: "  fix the export button\n" });
  });

  it("refuses an empty or blank message, or one that isn't text", () => {
    for (const raw of [undefined, null, 42, "", "  \n\t"]) {
      expect(checkMessage(raw)).toEqual({ ok: false, error: "message is empty" });
    }
  });

  it("takes a message with no text when it carries images, but not text of another kind", () => {
    expect(checkMessage(undefined, true)).toEqual({ ok: true, value: "" });
    expect(checkMessage("", true)).toEqual({ ok: true, value: "" });
    expect(checkMessage("  ", true)).toEqual({ ok: true, value: "  " });
    expect(checkMessage(null, true)).toEqual({ ok: false, error: "message is empty" });
  });

  it("refuses a message over the length cap, and takes one at it", () => {
    expect(checkMessage("x".repeat(SESSION_CAPS.message + 1))).toEqual({
      ok: false,
      error: `message is longer than ${SESSION_CAPS.message} characters`,
    });
    expect(checkMessage("x".repeat(SESSION_CAPS.message)).ok).toBe(true);
  });
});
