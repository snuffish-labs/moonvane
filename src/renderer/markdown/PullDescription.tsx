// What a pull request you open from here says, as it will be read (plan ME5), in the sheets that open one.

import { type KeyboardEvent, useRef } from "react";
import { mostOn } from "../../shared/cloud-pull-text.js";
import { HOSTS, type LandingHost } from "../../shared/landing.js";
import { MarkdownField, useMarkdownSwitch } from "./Field.js";

/** Whether it is longer than the host takes, so it can't be sent. */
export const isTooLong = (description: string, host: LandingHost) => description.length > mostOn(host).description;

export function PullDescription(props: {
  host: LandingHost;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const { host, value, onChange, disabled } = props;
  const most = mostOn(host).description;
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
        {isTooLong(value, host) && (
          <p role="alert">
            {value.length - most} characters too long. {HOSTS[host].name} takes {most}.
          </p>
        )}
        {markdownSwitch}
      </div>
    </div>
  );
}
