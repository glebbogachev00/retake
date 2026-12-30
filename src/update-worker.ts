/**
 * The background half of Retake's updates, started detached by any command
 * (src/update.ts) so nothing a person runs ever waits on the network.
 *
 *   --check          ask the registry when due; update a global install when
 *                    something newer is out and nothing is running
 *   --after-update   bring the agent side (MCP registration, skill) in step
 *                    with this version: run by the new code, after any update
 */
import { VERSION } from "./paths.js";
import { stateDir } from "./busy.js";
import { checkNow, installKind, updatesOff } from "./update.js";
import { bringAgentSideInStep } from "./update-health.js";

const mode = process.argv[2];
try {
  if (mode === "--after-update") bringAgentSideInStep();
  else if (mode === "--check" && !updatesOff()) await checkNow({ dir: stateDir(), install: installKind(), version: VERSION });
} catch { /* a background check fails silently; the next one tries again */ }
process.exit(0);
