import { Book, Bug, Flag, SquareCheck } from "lucide-react";

/** The icons of the types Azure DevOps comes with; a team's own type shows as a story, by its own name. */
const TYPE_ICONS: Record<string, typeof Bug> = { Bug, Task: SquareCheck, Epic: Flag, Feature: Flag };

export function TypeIcon({ type }: { type: string }) {
  const Icon = TYPE_ICONS[type] ?? Book;
  return <Icon size={14} role="img" aria-label={type} />;
}
