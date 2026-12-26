/** `text` in runs, those that hold a word marked. */
export function markedRuns(text: string, words: string[]): { text: string; at: number; on: boolean }[] {
  const lower = text.toLowerCase();
  const on = new Array<boolean>(text.length).fill(false);
  // A letter that is longer in lower case would put every mark after it in the wrong place.
  if (lower.length === text.length)
    for (const w of words)
      for (let i = lower.indexOf(w); i >= 0; i = lower.indexOf(w, i + 1)) on.fill(true, i, i + w.length);
  const runs: { text: string; at: number; on: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = runs.at(-1);
    if (last && last.on === on[i]) last.text += text.charAt(i);
    else runs.push({ text: text.charAt(i), at: i, on: on[i] ?? false });
  }
  return runs;
}
