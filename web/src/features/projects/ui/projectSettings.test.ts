import { describe, expect, it } from "vitest";
import { changelogModeKey, filesByFolder } from "./projectSettings.ts";

describe("filesByFolder", () => {
  it("groups the files by their folder, the home's own files first, each folder in order", () => {
    expect(filesByFolder(["components/web.md", ".planning/pages/home.md", "selo.yaml", ".planning/pages/about.md", "VERSION", ".planning/changelog.md"])).toEqual([
      { folder: "", files: ["VERSION", "selo.yaml"] },
      { folder: ".planning", files: ["changelog.md"] },
      { folder: ".planning/pages", files: ["about.md", "home.md"] },
      { folder: "components", files: ["web.md"] },
    ]);
  });

  it("gives no group for no file", () => {
    expect(filesByFolder([])).toEqual([]);
  });

  it("has no group of the home's own files when every file sits in a folder", () => {
    expect(filesByFolder(["a/b.md"])).toEqual([{ folder: "a", files: ["b.md"] }]);
  });
});

describe("changelogModeKey", () => {
  it("names each changelog mode", () => {
    expect(changelogModeKey("file")).toBe("projects.config.changelog.file");
    expect(changelogModeKey("fragments")).toBe("projects.config.changelog.fragments");
    expect(changelogModeKey("fragments-keep")).toBe("projects.config.changelog.fragmentsKeep");
  });
});
