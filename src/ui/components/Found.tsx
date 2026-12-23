type Props = {
  text: string;
  /** The places of the letters in the whole name. */
  at: ReadonlySet<number> | undefined;
  /** Where in the name `text` starts. */
  from: number;
};

/** A name's part with the letters a filter found in it marked. */
export function Found({ text, at, from }: Props) {
  // Neighbours together, so a run is one mark.
  const runs: { text: string; on: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = runs.at(-1);
    const on = at?.has(from + i) === true;
    if (last?.on === on) last.text += text.charAt(i);
    else runs.push({ text: text.charAt(i), on });
  }
  return runs.map((run, i) =>
    run.on ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: a run's place in its text is its identity.
      <b key={i} className="kd-found">
        {run.text}
      </b>
    ) : (
      run.text
    ),
  );
}
