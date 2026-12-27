// What the demonstrations of the group On your iPhone start from: Settings › Phone on the computer, and the phone's own page.

import type { PhoneState } from "../../../shared/phone.js";
import { clockAt } from "../coordinator-data.js";
import { start, waiting } from "../demo-data.js";
import { phone, works } from "../phone-data.js";
import { answerAtComputer, showPhone, tapNotification } from "../phone-page.js";
import { answerSettings } from "../settings-answers.js";
import type { Start } from "../start.js";

const data = { ...start, waiting };
const paired: PhoneState = { tailscale: "running", address: works, code: null, phones: [phone] };
/** The time of the phone's boards. */
const at = clockAt(22, 14);

export const starts: Record<string, () => Start> = {
  "no phone yet": () => {
    let phones: ReturnType<typeof answerSettings> | null = null;
    return {
      data,
      answers: (bridge) => {
        phones = answerSettings(bridge);
      },
      happens: {
        "the iPhone scans it": () =>
          phones?.phoneIs({ code: null, phones: [{ ...phone, pairedAt: Date.now(), seenAt: Date.now() }] }),
      },
    };
  },
  "a paired phone": () => ({ data, answers: (bridge) => void answerSettings(bridge, { phone: paired }) }),
  "on the phone": () => ({
    data,
    at,
    page: showPhone,
    happens: { "Search filters is answered at the computer": () => answerAtComputer("b") },
  }),
  "not asked about notifications": () => ({
    data,
    at,
    page: () => showPhone(true),
    happens: { "you tap a notification": () => void tapNotification({ session: "a", card: "a" }) },
  }),
};
