import type { Teammate } from "@moonvane/azure-devops/protocol";
import { Avatar } from "../../parts/Avatar.js";
import type { Row } from "./Tasks.js";

/**
 * Who gets a task: Nobody until you pick someone. Colliding names show their email to tell them apart, or on GitHub
 * their login, which is the `id` there.
 */
export function Who(props: { row: Row; people: Teammate[]; disabled: boolean; onWho: (who: string | null) => void }) {
  const { row, people, disabled, onWho } = props;
  const person = people.find((p) => p.id === row.who);
  const collides = (p: Teammate) => people.some((q) => q.id !== p.id && q.name.toLowerCase() === p.name.toLowerCase());
  return (
    <span className="kd-split-who" title={person && collides(person) ? (person.email ?? person.id) : undefined}>
      {person && <Avatar name={person.name} avatar={person.avatar} />}
      <span className="kd-select">
        <select
          aria-label={`Who gets “${row.title}”`}
          value={row.who ?? ""}
          disabled={disabled}
          onChange={(e) => onWho(e.target.value || null)}
        >
          <option value="">Nobody</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.you ? "You" : collides(p) ? `${p.name} (${p.email ?? p.id})` : p.name}
            </option>
          ))}
        </select>
      </span>
    </span>
  );
}
