import { File, Paths } from "expo-file-system";

const file = new File(Paths.document, "computers.txt");

/** Which computers stand in the row, in order, and which one shows. They are only addresses: each page's own cookie is what lets this phone in. */
export type Kept = { shown: string | null; hosts: string[] };

/** The one that shows is on the first line, which is empty while none does, and the row on the lines after it. */
export function keptComputers(): Kept {
  const [shown = "", ...hosts] = file.exists ? file.textSync().split("\n") : [];
  return { shown: shown || (hosts[0] ?? null), hosts };
}

export const keepComputers = ({ shown, hosts }: Kept): void => file.writeSync([shown ?? "", ...hosts].join("\n"));
