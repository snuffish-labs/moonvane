/** Who has an issue, as a change sends it: their logins in one order, so that two of them can be compared. */
export const loginsOf = (people: readonly { id?: string | null }[]) =>
  people
    .flatMap(({ id }) => id ?? [])
    .sort()
    .join(", ");
