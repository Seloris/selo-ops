import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readConfig } from "../../src/config.js";
import { createTrustService, FolderNotTrustedError } from "../../src/features/trust/trust.service.js";
import type { AppError } from "../../src/shared/errors.js";

describe("createTrustService", () => {
  // `project` BR-66: never the home folder nor a parent of it.
  it.each(["the home folder", "a folder holding it"])("gives no trust to %s", async (place) => {
    // Arrange
    const parent = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-ops-trust-home-"))).replace(/\\/g, "/");
    const home = `${parent}/me`;
    mkdirSync(home);
    const trusted: string[] = [];
    const service = createTrustService({
      file: { isTrusted: () => false, trust: (folder) => Promise.resolve(void trusted.push(folder)) },
      terminal: { open: () => Promise.resolve(), commandOf: () => "" },
      home,
    });
    const idOf = (folder: string) => {
      try {
        service.assertTrusted(folder, "launch");
      } catch (error) {
        if (error instanceof FolderNotTrustedError) return error.untrusted.id;
      }
      throw new Error("not refused");
    };

    // Act
    const code = await service.trust(idOf(place === "the home folder" ? home : parent)).then(() => "none", (error: unknown) => (error as AppError).code);

    // Assert
    expect(code).toBe("trust_home_folder");
    expect(trusted).toEqual([]);
  });

  // The suite's own guard (`vitest.config.ts`): the default paths lead to a temporary home, never the person's.
  it("runs with the person's own configuration out of reach", () => {
    // Act
    const files = [readConfig().claudeConfigFile, readConfig({}).claudeConfigFile];

    // Assert
    expect(homedir()).toContain("selo-ops-home-");
    for (const file of files) expect(file).toContain("selo-ops-home-");
  });
});
