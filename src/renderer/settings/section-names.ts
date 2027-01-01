/**
 * Settings' sections by their id, in order. Apart from their rows, as the window needs only the names to start, and the
 * rows' page loads when Settings opens.
 */
export const SECTION_NAMES = {
  general: "General",
  appearance: "Appearance",
  code: "Code and diffs",
  sessions: "Sessions",
  surfaces: "Surfaces",
  "needs-you": "Needs you & alerts",
  permissions: "Permissions",
  phone: "Phone",
  server: "Your server",
  accounts: "Accounts",
  servers: "Servers and plugins",
  projects: "Projects",
  keyboard: "Keyboard",
  vim: "Vim",
  advanced: "Advanced",
} as const;
