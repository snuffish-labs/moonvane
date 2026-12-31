import { File, Paths } from "expo-file-system";

const file = new File(Paths.document, "host.txt");

/** The computer the app opens at launch. It is only an address: the page's own cookie is what lets this phone in. */
export const keptHost = (): string | null => (file.exists ? file.textSync().trim() || null : null);

export const keepHost = (host: string): void => file.writeSync(host);
