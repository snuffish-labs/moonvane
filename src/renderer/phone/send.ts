import type { PhoneSends } from "../../shared/phone.js";
import { errorText } from "../error-text.js";

/** Sends MoonVane what you did; resolves with why it didn't take it, or null when it did. */
export async function send<P extends keyof PhoneSends>(path: P, body: PhoneSends[P]): Promise<string | null> {
  try {
    const reply = await fetch(path, { method: "POST", body: JSON.stringify(body) });
    return reply.ok ? null : await reply.text();
  } catch (err) {
    return `Couldn't reach your computer. ${errorText(err)}`;
  }
}
