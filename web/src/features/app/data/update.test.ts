import { describe, expect, it } from "vitest";
import { parseChangelog } from "../../projects/ui/changelog.ts";
import { entriesBetween, isNewer, offeredUpdate, RESTART_WAIT_MS, waitForApi } from "./update.ts";

describe("isNewer", () => {
  it("compares MAJOR then MINOR as numbers", () => {
    // Act
    const cases = [isNewer("0.10", "0.9"), isNewer("0.9", "0.10"), isNewer("1.0", "0.12"), isNewer("0.3", "0.3")];

    // Assert
    expect(cases).toEqual([true, false, true, false]);
  });

  it("never reads a missing version as newer or older", () => {
    // Act
    const cases = [isNewer(null, "0.3"), isNewer("0.3", null), isNewer("x", "0.3"), isNewer(undefined, undefined)];

    // Assert
    expect(cases).toEqual([false, false, false, false]);
  });
});

describe("offeredUpdate", () => {
  const running = { web: "0.3", api: "0.3" };
  const none = { web: null, api: null, installer: null };

  it("offers nothing when nothing built is newer", () => {
    // Act
    const update = offeredUpdate({ running, built: { web: "0.3", api: "0.3", installer: "0.3" }, desktopApp: "0.3.0", isDevServer: false });

    // Assert
    expect(update).toBeNull();
  });

  it("reloads in a browser when only the interface is newer", () => {
    // Act
    const update = offeredUpdate({ running, built: { ...none, web: "0.4" }, desktopApp: null, isDevServer: false });

    // Assert
    expect(update).toEqual({ version: "0.4", action: "reload", from: "0.3" });
  });

  it("restarts in a browser when the API is newer, naming the newest version", () => {
    // Act
    const update = offeredUpdate({ running, built: { web: "0.4", api: "0.10", installer: null }, desktopApp: null, isDevServer: false });

    // Assert
    expect(update).toEqual({ version: "0.10", action: "restart", from: "0.3" });
  });

  it("ignores the installer in a browser", () => {
    // Act
    const update = offeredUpdate({ running, built: { ...none, installer: "0.9" }, desktopApp: null, isDevServer: false });

    // Assert
    expect(update).toBeNull();
  });

  it("installs in the desktop app when its installer is newer than the app", () => {
    // Act
    const update = offeredUpdate({ running, built: { web: "0.4", api: null, installer: "0.4" }, desktopApp: "0.3.0", isDevServer: false });

    // Assert
    expect(update).toEqual({ version: "0.4", action: "install", from: "0.3" });
  });

  it("restarts in the desktop app when only the interface is newer", () => {
    // Act
    const update = offeredUpdate({ running, built: { web: "0.4", api: null, installer: "0.3" }, desktopApp: "0.3.0", isDevServer: false });

    // Assert
    expect(update).toEqual({ version: "0.4", action: "restart", from: "0.3" });
  });

  it("compares no interface nor API on the dev servers, the installer still", () => {
    // Act
    const browser = offeredUpdate({ running, built: { web: "0.4", api: "0.4", installer: null }, desktopApp: null, isDevServer: true });
    const desktop = offeredUpdate({ running, built: { web: "0.4", api: "0.4", installer: "0.4" }, desktopApp: "0.3.0", isDevServer: true });

    // Assert
    expect(browser).toBeNull();
    expect(desktop).toEqual({ version: "0.4", action: "install", from: "0.3" });
  });

  it("names the app's version as the one in use when the interface already runs the installer's", () => {
    // Act
    const update = offeredUpdate({ running: { web: "0.4", api: "0.4" }, built: { web: "0.4", api: "0.4", installer: "0.4" }, desktopApp: "0.3.0", isDevServer: false });

    // Assert
    expect(update).toEqual({ version: "0.4", action: "install", from: "0.3" });
  });
});

describe("entriesBetween", () => {
  const days = parseChangelog(
    [
      "# Changelog",
      "## 0.10 — 2026-11-20",
      "- Added — Ten.",
      "## 0.9 — 2026-11-19",
      "### 2026-11-19",
      "- Fixed — Nine b.",
      "### 2026-11-18",
      "- Changed — Nine a.",
      "## 0.8 — 2026-11-17",
      "- Added — Eight.",
    ].join("\n"),
  );

  it("keeps the versions after the running one up to the offered one, newest first, one group each", () => {
    // Act
    const groups = entriesBetween(days, "0.8", "0.10");

    // Assert
    expect(groups.map((g) => [g.version, g.entries.map((e) => e.text)])).toEqual([
      ["0.10", ["Ten."]],
      ["0.9", ["Nine b.", "Nine a."]],
    ]);
  });

  it("is empty when no version lies in between", () => {
    // Act
    const groups = entriesBetween(days, "0.10", "0.11");

    // Assert
    expect(groups).toEqual([]);
  });
});

describe("waitForApi", () => {
  // A fake clock: each pause moves it forward; `reads` are the health reads in order, the last one repeated.
  async function wait(before: string | null, reads: ({ version: string | null } | "failed")[]) {
    let time = 0;
    let count = 0;
    await waitForApi(
      before,
      async () => reads[Math.min(count++, reads.length - 1)] ?? "failed",
      async (ms) => {
        time += ms;
      },
      () => time,
    );
    return { count, time };
  }

  it("returns once the API answers with a new version", async () => {
    // Act
    const result = await wait("0.3", [{ version: "0.3" }, { version: "0.4" }]);

    // Assert
    expect(result.count).toBe(2);
  });

  it("returns once the API answers after a failed read, on the same version", async () => {
    // Act
    const result = await wait("0.3", [{ version: "0.3" }, "failed", { version: "0.3" }]);

    // Assert
    expect(result.count).toBe(3);
  });

  it("gives up after a minute when the API never comes back", async () => {
    // Act
    const result = await wait("0.3", ["failed"]);

    // Assert
    expect(result.time).toBe(RESTART_WAIT_MS);
  });
});

