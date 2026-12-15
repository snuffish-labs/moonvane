/** A key chip: the shortcut a button or row answers to. Hidden under a coarse pointer. */
export function Kbd({ keys }: { keys: string }) {
  return <kbd className="kd-kbd">{keys}</kbd>;
}
