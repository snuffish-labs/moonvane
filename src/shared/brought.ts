// What of a session's work on your own server only that has, in words. Pure.

const counted = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

/** `2 commits and 3 files not committed`; "" for nothing. */
export const broughtWords = ({ commits, files }: { commits: number; files: number }): string =>
  [
    ...(commits > 0 ? [counted(commits, "commit")] : []),
    ...(files > 0 ? [`${counted(files, "file")} not committed`] : []),
  ].join(" and ");
