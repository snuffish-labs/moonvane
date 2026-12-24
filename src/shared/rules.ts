// What a coordinator may decide without you (decision 0092), as main gives it to its Rules page. Types only.

/** Something you typed to it for the work it has now, and noted by it as a word, or answered it. */
export type WordOfYours = {
  id: string;
  /** As you typed or picked it. */
  quote: string;
  /** When you sent the message it is from, or gave the answer it is. */
  saidAt: number;
  /** How many messages it sent under it. */
  used: number;
  /** You took one of those back, so it may act under it no more. */
  takenBack: boolean;
  /** You answered it to a question of the coordinator's own. */
  answer?: true;
};

/** A rule you typed on the page, for whichever coordinator works in the repository, until you remove it. */
export type StandingRule = {
  id: string;
  /** The coordinator's folder in the repository it is for. */
  folder: string;
  text: string;
  /** When each message under it was sent, oldest first. */
  usedAt: number[];
};

export type Rules = { words: WordOfYours[]; standing: StandingRule[] };
