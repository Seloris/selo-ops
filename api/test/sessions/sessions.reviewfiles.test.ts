import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createReviewablePaths, isTestPath, listedFilesOf, listPromptOf, type ChangedFile, type ComponentLayout } from "../../src/features/sessions/sessions.reviewfiles.js";

// `session` BR-109, BR-110: which files a launched guided review reads, their order, and the request that describes them.

const COMPONENTS: ComponentLayout[] = [
  { name: "api", path: "api", handoff: "api/openapi.json", layers: ["db", "services", "routes"] },
  { name: "web", path: "web", handoff: null, layers: [] },
];
const changed = (path: string, overrides: Partial<ChangedFile> = {}): ChangedFile => ({ path, kind: "changed", diff: `diff of ${path}`, isCut: false, ...overrides });
const about = (path: string, layer: string | null = null, isGenerated = false) => ({ path, line: `Ce que fait ${path}`, layer, isGenerated });

describe("the files to read", () => {
  it("keeps code and tests, never selo's files, instructions, records, locks, prose, images nor a path outside", () => {
    // Arrange
    const isReviewable = createReviewablePaths();
    const kept = ["api/src/todo.ts", "api/test/todo.test.ts", "web/src/index.css", "scripts/land.mjs", "docker-compose.yml", "api/src/changelog.ts"];
    const left = [
      ".planning/pages/home.md", ".planning/mockups/home.html", ".selo/selo.yaml", ".claude/settings.json", "api/CLAUDE.md", "AGENTS.md", "CHANGELOG.md", "plugins/x/changelog.d/a.md", "VERSION",
      "api/package-lock.json", "Cargo.lock", "README.md", "notes.txt", "web/public/logo.png", "C:/vault/Artefacts/todo/app.ts", "../other/app.ts", "/tmp/app.ts",
    ];

    // Act / Assert
    expect([...kept, ...left].filter((path) => isReviewable(path, []))).toEqual(kept);
  });

  it("reads Markdown as code inside a plugin alone, its instructions and changelog left out", () => {
    // Arrange
    const root = mkdtempSync(join(tmpdir(), "selo-ops-plugin-"));
    mkdirSync(join(root, "plugins", "flow", ".claude-plugin"), { recursive: true });
    const isReviewable = createReviewablePaths();

    // Act
    const kept = ["plugins/flow/skills/run/SKILL.md", "plugins/flow/CLAUDE.md", "plugins/flow/CHANGELOG.md", "docs/guide.md"].filter((path) => isReviewable(path, [root]));

    // Assert
    expect(kept).toEqual(["plugins/flow/skills/run/SKILL.md"]);
  });

  it("tells a test by its folder or its name", () => {
    expect(["test/a.ts", "src/__tests__/a.ts", "src/a.test.ts", "src/a.spec.tsx", "pkg/a_test.go", "tests/test_a.py", "Todo.Tests/A.cs", "src/TodoTests.cs"].every(isTestPath)).toBe(true);
    expect(["src/latest.ts", "src/contest/a.ts", "src/testing.ts"].some(isTestPath)).toBe(false);
  });
});

describe("listedFilesOf", () => {
  it("orders the components, each one's code by layer then its tests, a file outside them last", () => {
    // Arrange
    const files = ["scripts/a.mjs", "web/src/App.tsx", "api/test/todo.test.ts", "api/src/todo.routes.ts", "api/src/todo.table.ts", "api/src/other.ts"].map((p) => changed(p));
    const answer = { files: [about("api/src/todo.routes.ts", "routes"), about("api/src/todo.table.ts", "db"), about("api/src/other.ts", "unknown"), about("api/test/todo.test.ts", "db"), about("web/src/App.tsx"), about("scripts/a.mjs")] };

    // Act
    const listed = listedFilesOf(answer, files, COMPONENTS);

    // Assert
    expect(listed?.map((f) => [f.path, f.component, f.test])).toEqual([
      ["api/src/todo.table.ts", "api", false],
      ["api/src/todo.routes.ts", "api", false],
      ["api/src/other.ts", "api", false],
      ["api/test/todo.test.ts", "api", true],
      ["web/src/App.tsx", "web", false],
      ["scripts/a.mjs", null, false],
    ]);
  });

  it("leaves a generated file out, lists one with no sentence without it and ignores an unknown path", () => {
    // Arrange
    const files = [changed("web/src/schema.d.ts"), changed("web/src/App.tsx"), changed("web/src/main.tsx", { kind: "new" })];

    // Act
    const listed = listedFilesOf({ files: [about("web/src/schema.d.ts", null, true), { ...about("web/src/App.tsx"), line: " Une ligne\n  coupée " }, about("web/src/ghost.tsx")] }, files, COMPONENTS);

    // Assert
    expect(listed?.map((f) => [f.path, f.kind, f.line])).toEqual([["web/src/App.tsx", "changed", "Une ligne coupée"], ["web/src/main.tsx", "new", ""]]);
  });

  it("reads an answer of another shape as none", () => {
    expect(listedFilesOf(undefined, [changed("a.ts")], [])).toBeNull();
    expect(listedFilesOf({ files: "none" }, [changed("a.ts")], [])).toBeNull();
  });
});

describe("listPromptOf", () => {
  it("cuts each file's diff, then every file's, and names each file all the same", () => {
    // Arrange
    const files = Array.from({ length: 20 }, (_, i) => changed(`api/src/f${String(i)}.ts`, { diff: "x".repeat(50_000) }));

    // Act
    const prompt = listPromptOf({ files, components: COMPONENTS, subjects: ["feat(todo): add"], recap: "Ajout fait" });

    // Assert
    expect(prompt.length).toBeLessThan(305_000);
    expect(files.every((f) => prompt.includes(`### ${f.path} (changed, component api)`))).toBe(true);
    expect(prompt).toContain("api: db, services, routes");
    expect(prompt).toContain("- feat(todo): add");
    expect(prompt).toContain("Recap: Ajout fait");
    expect(prompt).toContain("(diff not shown)");
  });
});
