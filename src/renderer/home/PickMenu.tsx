// The mode or the model in home's message box, and its menu, laid out as the one of where a session runs (boards
// New-session-mode and New-session-model).

import type { ProviderId } from "@moonvane/core/protocol";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { Fragment, type KeyboardEvent, useRef, useState } from "react";
import { Kbd } from "../../ui/components/Kbd.js";
import { ProviderBadge, type ProviderModelChoice, providerName } from "../parts/provider-badge.js";

export function PickMenu<T extends string>(props: {
  name: "Mode" | "Model" | "Branch base";
  /** Null stands for the one in the user's Claude Code settings. `title` is what the row says on hover. */
  choices: { value: T | null; label: string; note: string; title?: string }[];
  picked: T | null;
  onPick: (value: T | null) => void;
}) {
  const { name, choices, picked } = props;
  const [open, setOpen] = useState(false);
  // A pick goes on to the message, so the closing menu leaves the focus alone; Esc goes back to the button.
  const [went, setWent] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // The menu ends at Send's edge, as the one of where a session runs does.
  const [row, setRow] = useState<Element | null>(null);
  const label = choices.find((c) => c.value === picked)?.label ?? picked;
  const onOpenChange = (next: boolean) => {
    if (next) {
      setWent(false);
      setRow(trigger.current?.closest(".kd-composer-foot") ?? null);
    }
    setOpen(next);
  };
  const pick = (to: T | null) => {
    setWent(true);
    setOpen(false);
    props.onPick(to);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // The menu is over the window, whose own keys these would be too.
    e.stopPropagation();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const at = choices[Number(e.key) - 1];
    if (!at) return;
    e.preventDefault();
    pick(at.value);
  };
  return (
    <Menu open={open} onOpenChange={onOpenChange}>
      <MenuTrigger
        ref={trigger}
        className="kd-button kd-home-where"
        data-variant="secondary"
        aria-label={`${name}: ${label}`}
        // The button has the focus until the open menu takes it.
        onKeyDown={open ? onKeyDown : undefined}
      >
        <span>{label}</span>
        <span aria-hidden="true">▾</span>
      </MenuTrigger>
      <MenuContent
        className="kd-ctx kd-home-folders"
        aria-label={name}
        anchor={row}
        align="end"
        sideOffset={4}
        finalFocus={went ? "none" : "trigger"}
        onKeyDown={onKeyDown}
      >
        {choices.map((c, i) => (
          <MenuItem
            key={c.value}
            className="kd-ctx-item"
            value={c.value ?? "none"}
            label={c.label}
            title={c.title}
            aria-current={c.value === picked || undefined}
            onSelect={() => pick(c.value)}
          >
            <span className="kd-home-folder-name">{c.label}</span>
            <span className="kd-home-folder-path">{c.note}</span>
            <span className="kd-home-gap" />
            <Kbd keys={String(i + 1)} />
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

/** One provider section in New session's grouped Model menu (MP9, Direction E). */
export type ModelGroup = {
  provider: ProviderId;
  heading: string;
  choices: readonly ProviderModelChoice[];
};

/**
 * New session's grouped Model picker (Direction E): provider sections under uppercase headings, and a compact
 * `--info-surface` provider pill inside the trigger button only when a non-default provider is selected.
 */
export function ModelMenu(props: {
  groups: readonly ModelGroup[];
  provider: ProviderId;
  defaultProvider: ProviderId;
  picked: string | null;
  onPick: (provider: ProviderId, model: string | null) => void;
}) {
  const { groups, provider, defaultProvider, picked } = props;
  const [open, setOpen] = useState(false);
  const [went, setWent] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [row, setRow] = useState<Element | null>(null);
  const flat = groups.flatMap((g) => g.choices.map((c) => ({ ...c, provider: g.provider })));
  const active = groups.find((g) => g.provider === provider)?.choices.find((c) => c.value === picked);
  const label = active?.label ?? picked ?? "Default model";
  const nonDefault = provider !== defaultProvider;
  const onOpenChange = (next: boolean) => {
    if (next) {
      setWent(false);
      setRow(trigger.current?.closest(".kd-composer-foot") ?? null);
    }
    setOpen(next);
  };
  const pick = (toProvider: ProviderId, toModel: string | null) => {
    setWent(true);
    setOpen(false);
    props.onPick(toProvider, toModel);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const at = flat[Number(e.key) - 1];
    if (!at) return;
    e.preventDefault();
    pick(at.provider, at.value);
  };
  let offset = 0;
  return (
    <Menu open={open} onOpenChange={onOpenChange}>
      <MenuTrigger
        ref={trigger}
        className="kd-button kd-home-where"
        data-variant="secondary"
        aria-label={nonDefault ? `Model: ${providerName(provider)} ${label}` : `Model: ${label}`}
        onKeyDown={open ? onKeyDown : undefined}
      >
        {nonDefault && <ProviderBadge provider={provider} />}
        <span className="kd-home-where-label">{label}</span>
        <span aria-hidden="true">▾</span>
      </MenuTrigger>
      <MenuContent
        className="kd-ctx kd-home-folders"
        aria-label="Model"
        anchor={row}
        align="end"
        sideOffset={4}
        finalFocus={went ? "none" : "trigger"}
        onKeyDown={onKeyDown}
      >
        {groups.map((group, gi) => {
          const start = offset;
          offset += group.choices.length;
          return (
            <Fragment key={group.provider}>
              {gi > 0 && <MenuSeparator className="kd-ctx-rule" />}
              <div className="kd-folder-heading">{group.heading}</div>
              {group.choices.map((c, i) => {
                const index = start + i;
                return (
                  <MenuItem
                    key={`${group.provider}:${c.value ?? "default"}`}
                    className="kd-ctx-item"
                    value={`${group.provider}:${c.value ?? "default"}`}
                    label={c.label}
                    aria-current={(group.provider === provider && c.value === picked) || undefined}
                    onSelect={() => pick(group.provider, c.value)}
                  >
                    <span className="kd-home-folder-name">{c.label}</span>
                    <span className="kd-home-folder-path">{c.note}</span>
                    <span className="kd-home-gap" />
                    {index < 9 && <Kbd keys={String(index + 1)} />}
                  </MenuItem>
                );
              })}
            </Fragment>
          );
        })}
      </MenuContent>
    </Menu>
  );
}
