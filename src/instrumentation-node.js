// Node.js-only startup work (imported from instrumentation.js so the Edge bundle never sees Node APIs).
import { validateConfig } from "./server/lib/config.js";
import { startMaintenance } from "./server/lib/maintenance.js";

export function start() {
  try { validateConfig(); }
  catch (e) {
    // A misconfigured production server must not limp along serving errors: exit non-zero so the platform marks the deploy failed.
    console.error(`\n[demoforge] ${e.message}\n`);
    if (process.env.NODE_ENV === "production") process.exit(1);
    throw e;
  }
  startMaintenance();
}
