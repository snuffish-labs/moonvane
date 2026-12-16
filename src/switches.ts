// Klådler's on/off settings, in a module of their own so the Settings page can name them without settings.ts's fs.

/**
 * `systemJump`: ⌥⌘J (Ctrl+Alt+J) brings Klådler forward on the next waiting card from any app. `notifications`: a card
 * that opens while the window is out of sight shows as a notification. `dockBadge`: the waiting count on the app icon,
 * and one Dock bounce when the queue fills. `statusRing`: the Spark in the menu bar.
 */
export const SWITCHES = ["systemJump", "notifications", "dockBadge", "statusRing"] as const;
export type Switch = (typeof SWITCHES)[number];
