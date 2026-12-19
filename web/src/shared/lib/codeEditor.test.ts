import { describe, expect, it } from "vitest";
import { DEFAULT_EDITOR, EDITOR_THEMES, languageNameOf, monacoOptionsOf, monacoThemeOf } from "./codeEditor.ts";

describe("monacoThemeOf (`settings` BR-36)", () => {
  it("follows Selo Ops' Clair / Sombre for « Suivre Selo Ops »", () => {
    expect(monacoThemeOf("selo-ops", "dark")).toBe("vs-dark");
    expect(monacoThemeOf("selo-ops", "light")).toBe("vs");
  });

  it("draws each other theme whatever Selo Ops' look", () => {
    const drawn = EDITOR_THEMES.filter((th) => th !== "selo-ops").map((th) => [monacoThemeOf(th, "light"), monacoThemeOf(th, "dark")]);
    expect(drawn).toEqual([
      ["vs-dark", "vs-dark"],
      ["vs", "vs"],
      ["selo-monokai", "selo-monokai"],
      ["selo-github-dark", "selo-github-dark"],
      ["hc-black", "hc-black"],
    ]);
  });
});

describe("monacoOptionsOf (`settings` BR-36)", () => {
  it("reads the file's own indentation for « Suivre le projet », with the defaults", () => {
    expect(monacoOptionsOf(DEFAULT_EDITOR)).toEqual({ fontSize: 13, detectIndentation: true, wordWrap: "off", minimap: { enabled: true } });
  });

  it("forces 2 or 4 spaces, wraps lines and hides the minimap as set", () => {
    expect(monacoOptionsOf({ ...DEFAULT_EDITOR, fontSize: 16, tabSize: 4, isWordWrap: true, hasMinimap: false })).toEqual({
      fontSize: 16,
      detectIndentation: false,
      tabSize: 4,
      insertSpaces: true,
      wordWrap: "on",
      minimap: { enabled: false },
    });
  });
});

describe("languageNameOf (app FR-42)", () => {
  it("names the language from the file's extension, case aside", () => {
    expect(["a/b/0007_return_labels.sql", "web\\src\\Button.TSX", "x.cs", "deploy.ps1", "README.md", "app.scss"].map(languageNameOf)).toEqual([
      "SQL",
      "TSX / JSX",
      "C#",
      "Shell / PowerShell",
      "Markdown",
      "CSS / SCSS",
    ]);
  });

  it("names no language for another extension, none, or a dot file", () => {
    expect(["main.go", "Dockerfile", ".gitignore"].map(languageNameOf)).toEqual([null, null, null]);
  });
});
