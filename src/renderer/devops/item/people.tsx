// The people of an item, by the names its page has for them.

import type { WorkItemDetails, WorkItemPerson } from "@moonvane/azure-devops/protocol";
import { Avatar } from "../../parts/Avatar.js";

export const nameOf = (person: WorkItemPerson) => (person.you ? "You" : person.name);

/** All of them, as "You, Tove N."; `none` for nobody. */
export const namesOf = (people: readonly WorkItemPerson[], none = "nobody") => people.map(nameOf).join(", ") || none;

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
