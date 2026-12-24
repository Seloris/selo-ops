import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vitest/config";

// Windows may give the temp folder in its 8.3 short form (`JOHNDO~1`) while git answers with the long one, and the two
// never compare equal: every test process, and the ones it starts, inherit the long one.
process.env.TEMP = process.env.TMP = realpathSync.native(tmpdir());

// `project` BR-66: the person's own home, its `.claude.json` above all, is out of every test's reach, even one that would
// read the default paths.
const home = mkdtempSync(join(tmpdir(), "selo-ops-home-"));
process.env.HOME = process.env.USERPROFILE = home;
process.env.CLAUDE_CONFIG_DIR = join(home, ".claude");

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    // Every file opens its own in-memory PGlite at once: on a busy machine the first open, and the demo's seed (which
    // runs git), outlast the defaults.
    hookTimeout: 30_000,
    testTimeout: 15_000,
  },
});
