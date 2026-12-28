import type { SlashCommandInfo } from "@moonvane/core/protocol";

const command = (name: string, argumentHint: string, description: string): SlashCommandInfo => ({
  name,
  argumentHint,
  description,
});

/** The commands and skills the CT-slash boards list: Claude Code's own and those of shop-web, by name as it says them. */
export const SLASH_COMMANDS: SlashCommandInfo[] = [
  command(
    "accounting-export",
    "[month]",
    "Write the month's orders to the file accounting imports, with VAT per rate.",
  ),
  command("add-dir", "<path>", "Add a new working directory"),
  command("add-product", "<name>", "Add a product to the catalogue with its price, VAT rate and stock, then open it."),
  command("agents", "", "Manage agent configurations"),
  command(
    "check-refunds",
    "[order]",
    "Compare each refund with what Stripe paid back, and list the orders that differ.",
  ),
  command("clear", "", "Clear conversation history and free up context"),
  command("code-review", "[effort] [target]", "Review a pull request for bugs, then post what holds up."),
  command("compact", "[what to keep]", "Clear conversation history but keep a summary in context"),
  command("context", "", "Show what fills the context"),
  command("cost", "", "Show the total cost and duration of the current session"),
  command("doctor", "", "Check the installation and settings"),
  command("email-preview", "<template>", "Render an order email with example data and open it in the browser."),
  command("export", "[file name]", "Export the current conversation to a file or clipboard"),
  command(
    "find-rounding",
    "[path] [--fix]",
    "Finds every place that rounds money before it is added up. Reads the cart, checkout, receipt and refund code, runs each sum both ways on last month's orders, and lists the orders where the two differ by an öre or more. With --fix it moves the rounding to the order and shares what is left between the lines. Use it when a total is off by one, when accounting reports a difference, or when you hear \"the lines don't add up\".",
  ),
  command("help", "", "Show help and available commands"),
  command("hooks", "", "Manage hook configurations for tool events"),
  command("init", "", "Write a CLAUDE.md file with codebase documentation"),
  command("mcp", "", "Manage MCP servers"),
  command("memory", "", "Edit Claude memory files"),
  command(
    "migrate-orders",
    "<from> <to>",
    "Move orders between two versions of the schema, in batches it can take back.",
  ),
  command("model", "[model]", "Set the AI model for Claude Code"),
  command("permissions", "", "Manage allow and deny tool permission rules"),
  command("release-notes", "[version]", "Write the release notes from the merged pull requests."),
  command("review", "", "Review the changes in this folder"),
  command("seed-shop", "[orders]", "Fill the local shop with example customers and orders."),
  command("stripe-events", "[type]", "Replay Stripe's webhook events against the local shop."),
  command("vat-report", "<quarter>", "Add up the quarter's VAT per rate and compare it with what the shop charged."),
];
