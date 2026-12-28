// The pictures the user sent a coordinator, which it can pass on to a session it starts (decision NNNN). It names one by
// its number and never holds the picture. Kept in the profile, a folder by the coordinator's link and a file by the
// number, so a proposal put up again after a quit and a session that waits in the queue still have theirs. No Electron
// import, so tests drive it directly.

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, join, parse } from "node:path";
import { IMAGE_CAPS, type ImageInput } from "@moonvane/core/protocol";

/** The most characters of a message that say which one its pictures came with. */
const WORDS = 80;

const listed = new Intl.ListFormat("en-GB");
/** `image 3`, or `images 1, 2 and 3`. */
const imagesOf = (numbers: readonly number[]) =>
  `${numbers.length === 1 ? "image" : "images"} ${listed.format(numbers.map(String))}`;

function opening(text: string): string {
  const words = text.replace(/\s+/g, " ").trim();
  return words.length > WORDS ? `${words.slice(0, WORDS - 1)}…` : words;
}

/** The picture in `file`, as a message carries it. Throws when it can't be read. */
export const readPicture = (file: string): ImageInput => ({
  mimeType: `image/${extname(file).slice(1)}`,
  data: readFileSync(file).toString("base64"),
});

export class Pictures {
  #dir: string;
  #failed: (err: unknown) => void;
  /** By the coordinator's link, what it hasn't been told of yet. */
  #untold = new Map<string, string[]>();
  /** A coordinator kept here was in the list. Before that a launch may not have brought them back yet. */
  #seen = false;

  /** `failed` hears why pictures couldn't be kept. */
  constructor(dir: string, failed: (err: unknown) => void) {
    this.#dir = dir;
    this.#failed = failed;
  }

  /** The user sent a coordinator `images` with `text`: each gets the next number. */
  add(coordinator: string, images: readonly ImageInput[], text: string): void {
    try {
      const folder = join(this.#dir, coordinator);
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      const last = this.#of(coordinator).at(-1)?.number ?? 0;
      const numbers = images.map(({ mimeType, data }, i) => {
        const number = last + 1 + i;
        const file = join(folder, `${number}.${mimeType.replace("image/", "")}`);
        writeFileSync(file, Buffer.from(data, "base64"), { mode: 0o600 });
        return number;
      });
      const words = opening(text);
      const came = `${imagesOf(numbers)}, ${words ? `with “${words}”` : "in a message without words"}`;
      this.#untold.set(coordinator, [...(this.#untold.get(coordinator) ?? []), came]);
    } catch (err) {
      this.#failed(err);
    }
  }

  /** The numbers a coordinator hasn't been told yet, a line per message: they count as told. Null for none. */
  tell(coordinator: string): string | null {
    const lines = this.#untold.get(coordinator);
    this.#untold.delete(coordinator);
    return lines?.join("\n") ?? null;
  }

  /** The files of a coordinator's pictures `numbers`, for one message. Throws why it can't have them. */
  files(coordinator: string, numbers: readonly number[]): string[] {
    const kept = this.#of(coordinator);
    const files = numbers.map((number) => {
      const file = kept.find((one) => one.number === number)?.file;
      if (file !== undefined) return file;
      const has = kept.length === 0 ? "sent you none" : `sent you ${imagesOf(kept.map((one) => one.number))}`;
      throw new Error(`there is no image ${number}. The person ${has}.`);
    });
    if (files.length > IMAGE_CAPS.images)
      throw new Error(`its first message has room for ${IMAGE_CAPS.images} images, not ${files.length}.`);
    const size = files.reduce((sum, file) => sum + readPicture(file).data.length, 0);
    if (size > IMAGE_CAPS.imagesTotalChars)
      throw new Error(`${imagesOf(numbers)} are too large for one message together. Leave one out.`);
    return files;
  }

  /** Which `coordinators` there are, by link: the pictures of one that is gone go, but for those `needed` still. */
  follow(coordinators: ReadonlySet<string>, needed: readonly string[]): void {
    try {
      const kept = namesIn(this.#dir);
      this.#seen ||= kept.some((link) => coordinators.has(link));
      if (!this.#seen) return;
      const waits = new Set(needed.map(dirname));
      for (const link of kept) {
        const folder = join(this.#dir, link);
        if (!coordinators.has(link) && !waits.has(folder)) rmSync(folder, { recursive: true, force: true });
      }
    } catch (err) {
      this.#failed(err);
    }
  }

  #of(coordinator: string): { number: number; file: string }[] {
    const folder = join(this.#dir, coordinator);
    return (
      namesIn(folder)
        .map((name) => ({ number: Number(parse(name).name), file: join(folder, name) }))
        // Finder leaves files of its own.
        .filter(({ number }) => number > 0)
        .sort((a, b) => a.number - b.number)
    );
  }
}

/** What is in `folder`; nothing while it isn't there. */
function namesIn(folder: string): string[] {
  try {
    return readdirSync(folder);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}
