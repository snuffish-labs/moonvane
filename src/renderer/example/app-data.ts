// The running app of an example session: the servers its folder names, and what its page looks like. The example's
// bridge plays main's part (bridge.ts).

import { APP_SCREENS, type AppPage, type AppServer, NEW_PAGE } from "../../shared/app-pane.js";

export interface ExampleApp {
  servers: AppServer[];
  page?: AppPage;
  output?: string;
  /** A page as it opens, and the sizes it can be laid out in: the bridge is copied into a page, so it can import neither. */
  fresh: AppPage;
  screens: typeof APP_SCREENS;
  /** What is drawn where the page goes, as a whole page would look. */
  html: string;
  css: string;
}

/** A small shop's refund, as its own page would look: nothing of MoonVane's. */
const SHOP = `<header><b>Kaffehörnan</b><nav>Shop &nbsp; Orders &nbsp; Cart (3)</nav></header>
<main><h1>Refund order 10482</h1><p>Pick what comes back. The total is rounded once.</p>
<ul><li data-on>Ethiopia, 250 g<i>79.97</i></li><li data-on>Kenya, 500 g<i>149.00</i></li><li>Paper filters<i>50.93</i></li></ul>
<h2>To refund<i>228.97</i></h2><button>Refund 228.97</button></main>`;
const SHOP_LOOK = `:host { color: #22201c; background: #fbfaf7; font: 14px system-ui; }
header { display: flex; justify-content: space-between; padding: 14px 22px; border-bottom: 1px solid #e5e0d5; }
b, h1 { font-family: Georgia, serif; } b { font-size: 17px; } nav, p { color: #6b6558; font-size: 13px; }
main { max-width: 680px; margin: 0 auto; padding: 22px; } h1 { margin: 0 0 4px; font-size: 24px; font-weight: 400; }
p { margin: 0 0 18px; } ul { margin: 0; padding: 0; list-style: none; }
li { display: flex; gap: 12px; padding: 12px 0; border-bottom: 1px solid #ece7dc; }
li::before { box-sizing: border-box; width: 18px; height: 18px; border: 1.5px solid #7a5a35; border-radius: 4px; content: ""; }
li[data-on]::before { background: #7a5a35; } i { margin-left: auto; font-style: normal; }
h2 { display: flex; margin: 0; padding: 16px 0; font-size: 16px; }
button { padding: 11px 20px; border: 0; border-radius: 8px; background: #7a5a35; color: #fff; font: 600 14px system-ui; }`;

/** The shop's page and what stands behind it, neither of them started. */
const SERVERS: AppServer[] = [
  { name: "web", command: "npm run dev -- --port 5173", address: "http://localhost:5173", state: "off", why: null },
  { name: "api", command: "npm run api", address: "http://localhost:4000", state: "off", why: null },
];

export const shop = (now: Partial<ExampleApp> = {}): ExampleApp => ({
  ...{ servers: SERVERS, fresh: NEW_PAGE, screens: APP_SCREENS, html: SHOP, css: SHOP_LOOK },
  ...now,
});
