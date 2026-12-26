import { type ComponentProps, useEffect, useState } from "react";
import { keyOf } from "../../src/renderer/pulls/next.js";
import { PullsView as View } from "../../src/renderer/pulls/PullsView.js";
import { PULLS_START, type PullsAt } from "../../src/renderer/pulls/place.js";

type Props = Omit<ComponentProps<typeof View>, "at" | "onAt" | "onOpen"> & {
  /** Where it is, and goes to when it is given another; anywhere from there. */
  at?: Partial<PullsAt> | undefined;
  onOpen?: ComponentProps<typeof View>["onOpen"];
};

/** Pull requests, kept where you go in it, as the window does. A pull request opens here, as one with no session. */
export function PullsView({ at: given, onOpen, ...props }: Props) {
  const [at, setAt] = useState<PullsAt>({ ...PULLS_START, ...given });
  useEffect(() => setAt((was) => ({ ...was, ...given })), [given]);
  return (
    <View
      {...props}
      at={at}
      onAt={setAt}
      onOpen={
        onOpen ?? ((pull, how) => setAt({ ...PULLS_START, row: keyOf(pull), open: { key: keyOf(pull), ...how } }))
      }
    />
  );
}
