// What the sessions of a repository learned, as its coordinator or you noted it (decision 0083). Types only.

export type Note = {
  /** Of the line as it stands in its file: one that was changed since is another note. */
  id: string;
  text: string;
  /** The session it came from, by name; null for one you wrote. */
  from: string | null;
  /** Null for a line you typed in the file. */
  at: number | null;
};

export type SubjectNotes = { name: string; notes: Note[] };

export type RepositoryNotes = {
  /** By name. */
  subjects: SubjectNotes[];
  /** The files that can't be read, each with why. */
  unread: string[];
};

/** The notes on the repository of one of a coordinator's folders. */
export type FolderNotes = RepositoryNotes & { folder: string };
