// The people of an item, by the names its page has for them.

import type { WorkItemDetails, WorkItemPerson } from "@moonvane/azure-devops/protocol";
import { Avatar } from "../../parts/Avatar.js";

export const nameOf = (person: WorkItemPerson) => (person.you ? "You" : person.name);

/** The name, with the login after it when another of `among` has the same one. */
export function nameAmong(person: WorkItemPerson, among: readonly WorkItemPerson[]): string {
  const isNamesake = ({ id, name }: WorkItemPerson) =>
    id !== person.id && name.toLowerCase() === person.name.toLowerCase();
  return !person.you && among.some(isNamesake) ? `${person.name} (${person.id})` : nameOf(person);
}

/** All of them, as "You, Tove N."; `none` for nobody. */
export const namesOf = (people: readonly WorkItemPerson[], none = "nobody", among = people) =>
  people.map((person) => nameAmong(person, among)).join(", ") || none;

/** Those with the logins of `loginsOf`, by the names `known` has for them. */
export const peopleWith = (logins: string, known: readonly WorkItemPerson[]): WorkItemPerson[] =>
  logins
    .split(", ")
    .filter(Boolean)
    .map((id) => known.find((one) => one.id === id) ?? { id, name: id });

/** Everyone who has an item: several can have an issue on GitHub. */
export const haversOf = ({ people, assigned }: WorkItemDetails) => people ?? (assigned ? [assigned] : []);

/** You stand out by the accent; everyone else is neutral. */
export function Person({ person }: { person: WorkItemPerson }) {
  return (
    <span className="kd-item-person" data-you={person.you}>
      <Avatar name={person.name} avatar={person.avatar} />
    </span>
  );
}
