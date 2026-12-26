// Runs by itself in MoonVane's window once it stands (`main.tsx`), apart from the first paint: hands main each feature
// the first time you use it (plan TR15), while Settings has the Tour's marks on.

import { DEFAULT_KEY_MAP } from "../../shared/key-map.js";
import { bridge } from "../bridge.js";
import { isMac } from "../keys.js";
import { notice } from "./notice.js";

let keys = DEFAULT_KEY_MAP;
const failed = (err: Error) => {
  throw err;
};
bridge().onVimKeys((vim) => {
  keys = vim.keys;
}, failed);

/** Null while nothing is noticed. */
let stop: (() => void) | null = null;
let tried: Record<string, string> = {};

const used = (id: string) => {
  if (!Object.hasOwn(tried, id)) void bridge().tour.tried(id);
};

bridge().tour.marks((marks) => {
  tried = marks?.tried ?? {};
  if (marks) stop ??= notice({ mac: isMac(), keys: () => keys, used });
  else {
    stop?.();
    stop = null;
  }
}, failed);
