// What a pull request you open from here says, as it will be read (plan ME5), in the sheets that open one.

import { type KeyboardEvent, useRef } from "react";
import { DESCRIPTION_MAX } from "../../shared/cloud-pull-text.js";
import { MarkdownField, useMarkdownSwitch } from "./Field.js";

/** Whether it is longer than Azure DevOps takes, so it can't be sent. */
export const isTooLong = (description: string) => description.length > DESCRIPTION_MAX;

export function PullDescription(props: { value: string; onChange: (value: string) => void; disabled: boolean }) {
  const { value, onChange, disabled } = props;
  const field = useRef<HTMLElement>(null);
  const { asMarkdown, markdownSwitch, onKey } = useMarkdownSwitch();
  const onKeyDown = (e: KeyboardEvent) => {
    if (!e.defaultPrevented && onKey(e.nativeEvent)) e.preventDefault();
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: hears the switch's key from the field in it
    <div className="kd-prose-described" onKeyDown={onKeyDown}>
      <MarkdownField
        {...{ value, onChange, disabled, field, asMarkdown }}
        label="Description"
        lines={false}
        // The sheet opens on its title.
        quiet
      />
      <div className="kd-prose-under">
        {isTooLong(value) && (
          <p role="alert">
            {value.length - DESCRIPTION_MAX} characters too long. Azure DevOps takes {DESCRIPTION_MAX}.
          </p>
        )}
        {markdownSwitch}
      </div>
    </div>
  );
}
