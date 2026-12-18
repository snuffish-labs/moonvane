// Klådler's entry for session hosts (plan 0d5a, decision 0030): forks this module in a utilityProcess
// (with `--pool` for multiplexed sessions over per-session ports, or standalone for one session).
import { run, runPool } from "./main.js";

if (process.argv.includes("--pool")) runPool();
else run();
