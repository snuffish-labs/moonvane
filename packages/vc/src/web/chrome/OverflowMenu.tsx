import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { type ReactNode, useState } from "react";
import { type ReturnTarget, returnLabel, type SessionSettings, type UsageInfo } from "../../shared/protocol";
import { useAlerts } from "../state/useAlerts";
import { Badge, type BadgeInfo } from "./TopBar";

/** Model and effort in one line, `Opus 5.5 · high`, for the ⋯ menu. */
export function modelLabel(settings: SessionSettings): string {
  const row =
    settings.model !== null
      ? settings.models.find((m) => m.value === settings.model)
      : settings.models.find((m) => m.value === "default");
  const name = row?.displayName ?? settings.model ?? "Default model";
  return settings.effort ? `${name} · ${settings.effort}` : name;
}

/** Context, the tightest limit and the cost in one line, `38% · 5h 22% · $1.84`, for the ⋯ menu. */
export function usageLine(usage: UsageInfo): string {
  // The limit that matters most right now: the fullest window.
  const limit = usage.rateLimits
    .filter((r) => r.utilization !== null)
    .sort((a, b) => (b.utilization ?? 0) - (a.utilization ?? 0))[0];
  return [
    usage.context ? `${usage.context.percent}%` : "–",
    limit ? `${limit.window === "five_hour" ? "5h" : "limit"} ${limit.utilization}%` : null,
    usage.turns > 0 ? `$${usage.costUsd.toFixed(2)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export type OverflowProps = {
  badge: BadgeInfo;
  /** The contract in a few characters (`contractLine`), when there is one. */
  contract?: string;
  /** Model and effort (`modelLabel`), once the session reports them. */
  model?: string;
  /** Context, limit and cost (`usageLine`). */
  usage?: string;
  /** The session's own rows and actions show; false while Claude Code starts or after the hand-over. */
  full: boolean;
  onExport?: () => void;
  exporting?: boolean;
  onHistory?: () => void;
  /** Back to the CLI or the Claude app; absent after the hand-over. */
  onBack?: () => void;
  backDisabled?: boolean;
  returnTo?: ReturnTarget;
};

/**
 * The phone bar's ⋯ menu: the session's status, contract, model and usage as read-only rows,
 * then Alerts and the bar's actions. Modal, over a scrim below the bar.
 */
export function OverflowMenu(props: OverflowProps) {
  const [open, setOpen] = useState(false);
  const alerts = useAlerts();
  const info: [string, ReactNode][] = [["Status", <Badge key="b" {...props.badge} />]];
  if (props.full && props.contract) info.push(["Contract", props.contract]);
  if (props.full && props.model) info.push(["Model", props.model]);
  if (props.full && props.usage) info.push(["Usage", props.usage]);
  const run = (value: string) => {
    if (value === "export") props.onExport?.();
    else if (value === "history") props.onHistory?.();
    else if (value === "back") props.onBack?.();
  };
  return (
    <>
      {open && <div className="bar-more-scrim" aria-hidden="true" />}
      <Menu
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o) alerts.refresh();
        }}
        modal
        // The browser's permission prompt takes focus: the menu must not close under it.
        dismissible={!alerts.asking}
        onAction={run}
      >
        <MenuTrigger className="bar-more" aria-label="More">
          ⋯
        </MenuTrigger>
        <MenuContent className="bar-more-menu" side="bottom" align="end" sideOffset={4}>
          {info.map(([label, value]) => (
            <MenuGroup key={label} className="bar-more-info">
              <MenuGroupLabel className="bar-more-row">
                {label}
                <span className="bar-more-val">{value}</span>
              </MenuGroupLabel>
            </MenuGroup>
          ))}
          {props.full && (
            <MenuCheckboxItem
              className="bar-more-row"
              value="alerts"
              aria-label="Alerts"
              checked={alerts.on}
              closeOnSelect={false}
              onCheckedChange={(on) => void alerts.toggleAll(on)}
            >
              Alerts
              <span className="bar-more-val">{alerts.on ? "on" : "off"}</span>
            </MenuCheckboxItem>
          )}
          {props.onExport && (
            <MenuItem className="bar-more-row" value="export" disabled={Boolean(props.exporting)}>
              {props.exporting ? "⇩ Exporting…" : "⇩ Export"}
            </MenuItem>
          )}
          {props.onHistory && props.full && (
            <MenuItem className="bar-more-row" value="history">
              ☰ History
            </MenuItem>
          )}
          {props.onBack && (
            <MenuItem className="bar-more-row" value="back" disabled={Boolean(props.backDisabled)}>
              ⟲ Back to {returnLabel(props.returnTo)}
            </MenuItem>
          )}
        </MenuContent>
      </Menu>
    </>
  );
}
