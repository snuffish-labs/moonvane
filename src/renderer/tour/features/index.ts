import { CLOUD } from "./cloud.js";
import { COORDINATOR } from "./coordinator.js";
import type { FeatureGroup } from "./feature.js";
import { FINDING } from "./finding.js";
import { IN_A_SESSION } from "./in-a-session.js";
import { IPHONE } from "./iphone.js";
import { NEEDS_YOU } from "./needs-you.js";
import { ON_THE_STAGE } from "./on-the-stage.js";
import { OUTSIDE } from "./outside.js";
import { OWN_SERVER } from "./own-server.js";
import { PLANS } from "./plans.js";
import { PULLS } from "./pulls.js";
import { REVIEWING } from "./reviewing.js";
import { SIDEBAR } from "./sidebar.js";
import { STARTING } from "./starting.js";
import { THE_APP } from "./the-app.js";
import { WORK_ITEMS } from "./work-items.js";

/** Every feature, in the order the Tour lists them. */
export const FEATURE_GROUPS: readonly FeatureGroup[] = [
  STARTING,
  IN_A_SESSION,
  ON_THE_STAGE,
  NEEDS_YOU,
  REVIEWING,
  SIDEBAR,
  PLANS,
  COORDINATOR,
  CLOUD,
  OWN_SERVER,
  PULLS,
  WORK_ITEMS,
  FINDING,
  IPHONE,
  THE_APP,
  OUTSIDE,
];
