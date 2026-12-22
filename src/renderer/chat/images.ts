import { IMAGE_CAPS, IMAGE_TYPES, type ImageInput } from "@moonvane/core/protocol";
import { useCallback, useMemo, useRef, useState } from "react";

/** A pasted image waiting in the message box. */
export type Attachment = ImageInput & { id: string };

/** Claude's recommended longest side; larger images are scaled down before sending. */
const MAX_SIDE = 1568;
/** Bytes that fit IMAGE_CAPS.imageChars once base64-encoded. */
const MAX_BYTES = Math.floor((IMAGE_CAPS.imageChars * 3) / 4);
const JPEG_QUALITY = 0.85;

const allowed = (type: string) => (IMAGE_TYPES as readonly string[]).includes(type);

/** The image files in a paste or drop. */
export function imageFiles(data: DataTransfer | null): File[] {
  return Array.from(data?.files ?? []).filter((f) => f.type.startsWith("image/"));
}

export const dataUrl = (image: ImageInput) => `data:${image.mimeType};base64,${image.data}`;

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((done) => canvas.toBlob(done, type, quality));
}

/** The image scaled down to Claude's limits as PNG, or JPEG if PNG is still too big; null when it already fits. */
async function reencode(file: File): Promise<Blob | null> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= MAX_BYTES && allowed(file.type)) return null;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const png = await toBlob(canvas, "image/png");
    if (png && png.size <= MAX_BYTES) return png;
    return toBlob(canvas, "image/jpeg", JPEG_QUALITY);
  } finally {
    bitmap.close();
  }
}

function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error ?? new Error("Couldn't read the image."));
    reader.readAsDataURL(blob);
  });
}

/**
 * Reads a pasted file into an attachment, scaled to Claude's limits. An image the browser can't decode goes as it
 * is, and the type and size checks then say why it can't be sent. Throws a message fit for the user.
 */
export async function readImage(file: File): Promise<Attachment> {
  const scaled = await reencode(file).catch(() => null);
  const blob = scaled ?? file;
  if (!allowed(blob.type)) throw new Error("Only PNG, JPEG, GIF and WebP images can be sent.");
  if (blob.size > MAX_BYTES) throw new Error("That image is too large to send.");
  return { id: crypto.randomUUID(), mimeType: blob.type, data: await base64(blob) };
}

/** Why these images can't all go in one message, or null when they can. */
export function attachmentProblem(list: readonly ImageInput[]): string | null {
  if (list.length > IMAGE_CAPS.images) return `At most ${IMAGE_CAPS.images} images per message.`;
  if (list.reduce((n, i) => n + i.data.length, 0) > IMAGE_CAPS.imagesTotalChars) {
    return "These images are too large together. Remove one.";
  }
  return null;
}

/**
 * The message box's pasted images, owned above the box so every way of sending takes and clears them. Reads go
 * through a ref: an image still loading when the user sends must not bring back the ones just sent.
 */
export function useAttachments(onError: (message: string) => void) {
  const [attachments, setState] = useState<Attachment[]>([]);
  const current = useRef(attachments);
  const set = useCallback((next: Attachment[]) => {
    current.current = next;
    setState(next);
  }, []);
  const attach = useCallback(
    async (files: File[]) => {
      const read = await Promise.all(files.map(readImage)).catch((e: unknown) => {
        onError(e instanceof Error ? e.message : String(e));
        return null;
      });
      if (!read) return;
      const next = [...current.current, ...read];
      const problem = attachmentProblem(next);
      if (problem) onError(problem);
      else set(next);
    },
    [onError, set],
  );
  const remove = useCallback((id: string) => set(current.current.filter((a) => a.id !== id)), [set]);
  /** Puts `file` in the image's place, as drawing on it does; nothing if the image was sent or removed meanwhile. */
  const replace = useCallback(
    async (id: string, file: File) => {
      const read = await readImage(file).catch((e: unknown) => {
        onError(e instanceof Error ? e.message : String(e));
        return null;
      });
      if (!read) return;
      // The same id keeps its thumbnail, so focus can go back to it.
      const next = current.current.map((a) => (a.id === id ? { ...read, id } : a));
      const problem = attachmentProblem(next);
      if (problem) onError(problem);
      else set(next);
    },
    [onError, set],
  );
  /** Empties the list and returns what was in it, for the message being sent. */
  const take = useCallback(() => {
    const list = current.current;
    if (list.length) set([]);
    return list;
  }, [set]);
  /** Puts a sent message's images back, in place of what waits in the box. */
  const restore = useCallback(
    (images: readonly ImageInput[]) => set(images.map((i) => ({ ...i, id: crypto.randomUUID() }))),
    [set],
  );
  return useMemo(
    () => ({ attachments, attach, remove, replace, take, restore }),
    [attachments, attach, remove, replace, take, restore],
  );
}
