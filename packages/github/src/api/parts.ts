// The parts of GitHub's answers that several reads share, each checked where it enters.

import { isObject } from "@moonvane/core/json-file";
import type { Json } from "./ask.js";

export const text = (v: unknown, what: string): string => {
  if (typeof v !== "string") throw new Error(`GitHub sent ${what} without text`);
  return v;
};
export const count = (v: unknown, what: string): number => {
  if (typeof v !== "number") throw new Error(`GitHub sent ${what} without a number`);
  return v;
};
export const inside = (v: unknown): Json => (isObject(v) ? v : {});
export const nodes = (v: unknown): Json[] => {
  const list = inside(v).nodes;
  return Array.isArray(list) ? list.filter(isObject) : [];
};

export function commit(v: unknown): string {
  const id = text(v, "a commit");
  if (!/^[0-9a-f]{40,64}$/.test(id)) throw new Error(`GitHub sent a commit id that isn't one: ${JSON.stringify(id)}`);
  return id;
}

/** Someone deleted their account: GitHub sends nobody and shows @ghost. */
export const loginOf = (author: unknown) => (isObject(author) ? text(author.login, "a login") : "ghost");
export const personOf = (author: unknown) => {
  const login = loginOf(author);
  const { name } = inside(author);
  return { id: login, name: typeof name === "string" && name !== "" ? name : login };
};
