// The part of vc's WebSocket protocol Klådler speaks: cards and their answers.
// Copied from visual-companion's src/shared/protocol.ts; keep the shapes in step with it.
// The integration test in tests/card-watcher.test.ts runs against a real vc server to catch drift.

export type QuestionOption = { label: string; description: string; preview?: string };
export type Question = { question: string; header: string; multiSelect: boolean; options: QuestionOption[] };

export type ApprovalCard = {
  id: string;
  kind: "approval";
  tool: string;
  /** Command, path or short input summary. */
  detail: string;
  /** Rule "Always" would add for this session; null when the CLI offered none. */
  rule: string | null;
};
export type QuestionCard = { id: string; kind: "question"; questions: Question[] };
export type TrustCard = { id: string; kind: "trust"; cwd: string };
export type Card = ApprovalCard | QuestionCard | TrustCard;

export type ApprovalAnswer = { decision: "allow" | "always" | "deny"; note?: string };
export type QuestionAnswer = { answers: Record<string, string>; annotations?: Record<string, { notes?: string }> };
export type TrustAnswer = { trusted: boolean };

/** The one client message Klådler sends. */
export type AnswerMsg = { type: "answer"; id: string; answer: ApprovalAnswer | QuestionAnswer | TrustAnswer };

/** The server messages Klådler reads; vc sends many more, which it ignores. */
export type CardServerMsg =
  | { type: "hello"; cards: Card[] }
  | { type: "card"; card: Card }
  | { type: "card-closed"; id: string }
  | { type: string };
