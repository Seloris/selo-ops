import { mkdirSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { DEMO_UNTRUSTED, seedDemoTrust } from "../../src/seed/demo.trust.js";

it("trusts every seeded repository of the demo but one", () => {
  // Arrange
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-ops-demo-trust-")));
  for (const name of ["ledger-api", DEMO_UNTRUSTED]) mkdirSync(join(dir, "code", name, ".git"), { recursive: true });
  mkdirSync(join(dir, "code", ".plugins"));
  const file = join(dir, "claude", ".claude.json");

  // Act
  seedDemoTrust(file, join(dir, "code"));

  // Assert
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ projects: { [`${dir.replace(/\\/g, "/")}/code/ledger-api`]: { hasTrustDialogAccepted: true } } });
});
