import { knownError } from "./known-errors.js";

const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const inWords = (n: number): string => NUMBERS[n] ?? String(n);

/** What became of a coordinator, and what went wrong: how often its request failed, or that its process ended. */
export function coordinatorStopped(why: { error?: string | undefined; tries?: number | undefined }): string {
  const { error = "", tries = 1 } = why;
  const often = tries === 2 ? "twice" : `${inWords(tries)} times`;
  const what = tries > 1 ? `The request failed ${often}.` : knownError(error)?.what;
  return `The coordinator stopped. ${what ?? "Its request failed."}`;
}
