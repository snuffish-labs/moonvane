// Input validation caps for chat text, tool results, and pasted images.

import { IMAGE_CAPS, IMAGE_TYPES, type ImageInput, MESSAGE_CHARS } from "../protocol.js";

export const SESSION_CAPS = {
  /** Max size of one JSON frame over a renderer tab port (5 MB, covering pasted images). */
  tabMessage: 5_000_000,
  /** Max size of a single chat message or bash output. */
  message: MESSAGE_CHARS,
  /** Max size of a single tool result broadcast to tabs. */
  value: 20_000,
  images: IMAGE_CAPS.images,
  imageChars: IMAGE_CAPS.imageChars,
  imagesTotalChars: IMAGE_CAPS.imagesTotalChars,
} as const;

/** How much of the start of a long tool result stays: the line that says how it went, such as `Exit code 1`. */
const RESULT_HEAD = 200;

/** A tool result cut to `max` characters in its middle, where a line with … stands: a test runner's summary stands at its end. */
export function capResult(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, RESULT_HEAD)}\n…\n${s.slice(s.length - max + RESULT_HEAD)}` : s;
}

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Validates pasted images from the composer against count, MIME type, and base64 size caps. */
export function checkImages(raw: unknown): Checked<ImageInput[]> {
  if (raw === undefined) return { ok: true, value: [] };
  if (!Array.isArray(raw)) return { ok: false, error: "images must be a list" };
  if (raw.length > SESSION_CAPS.images)
    return { ok: false, error: `at most ${SESSION_CAPS.images} images per message` };
  let total = 0;
  const out: ImageInput[] = [];
  for (const [i, img] of raw.entries()) {
    if (!isObj(img) || typeof img.mimeType !== "string" || typeof img.data !== "string") {
      return { ok: false, error: `image ${i + 1} is malformed` };
    }
    if (!(IMAGE_TYPES as readonly string[]).includes(img.mimeType)) {
      return { ok: false, error: `image ${i + 1} must be PNG, JPEG, GIF or WebP` };
    }
    if (img.data.length > SESSION_CAPS.imageChars) return { ok: false, error: `image ${i + 1} is too large` };
    if (!BASE64.test(img.data)) return { ok: false, error: `image ${i + 1} is not valid base64` };
    total += img.data.length;
    out.push({ mimeType: img.mimeType, data: img.data });
  }
  if (total > SESSION_CAPS.imagesTotalChars) return { ok: false, error: "the images are too large together" };
  return { ok: true, value: out };
}

/** Validates composer chat text. Empty text is permitted when the message includes images. */
export function checkMessage(raw: unknown, hasImages = false): Checked<string> {
  if (hasImages && (raw === undefined || raw === "")) return { ok: true, value: "" };
  if (typeof raw !== "string" || (!raw.trim() && !hasImages)) return { ok: false, error: "message is empty" };
  if (raw.length > SESSION_CAPS.message) {
    return { ok: false, error: `message is longer than ${SESSION_CAPS.message} characters` };
  }
  return { ok: true, value: raw };
}
