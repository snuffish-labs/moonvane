// Klådler's entry for a session (plan 0d5a): its main process forks this module in a utilityProcess and waits for
// the host port's `ready`, so a session needs neither the `vc` launcher nor its URL line.
import { run } from "./main.js";

run();
