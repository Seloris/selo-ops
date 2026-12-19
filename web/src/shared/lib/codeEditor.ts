import type { components } from "../../api/schema.d.ts";
import type { Theme } from "./theme.ts";

// `settings` BR-36, app FR-42: « Éditeur de code », and what the code editor makes of it. Pure: no React, no Monaco.

export type EditorSettings = components["schemas"]["EditorSettings"];
export type EditorTheme = EditorSettings["theme"];

export const EDITOR_THEMES: readonly EditorTheme[] = ["selo-ops", "dark-plus", "light-plus", "monokai", "github-dark", "high-contrast"];
export const FONT_SIZES: readonly number[] = [11, 12, 13, 14, 15, 16, 17, 18, 19, 20];

// `settings` BR-36: each setting's default, as the API reads a stale value.
export const DEFAULT_EDITOR: EditorSettings = {
  theme: "selo-ops",
  fontSize: 13,
  tabSize: "project",
  isWordWrap: false,
  hasMinimap: true,
  diff: "side-by-side",
  keys: "vscode",
  isFormatOnValidate: true,
};

// The Monaco theme a setting draws: « Suivre Selo Ops » follows the header's Clair / Sombre (app FR-02); Monokai and
// GitHub Dark are defined by the editor from their theme data.
export function monacoThemeOf(theme: EditorTheme, appTheme: Theme): string {
  switch (theme) {
    case "selo-ops":
      return appTheme === "light" ? "vs" : "vs-dark";
    case "dark-plus":
      return "vs-dark";
    case "light-plus":
      return "vs";
    case "high-contrast":
      return "hc-black";
    case "monokai":
      return "selo-monokai";
    case "github-dark":
      return "selo-github-dark";
  }
}

// The editor's options a setting gives. « Suivre le projet » reads the indentation the file already has (no project
// setting is served), 2 or 4 force it.
export function monacoOptionsOf(s: EditorSettings) {
  return {
    fontSize: s.fontSize,
    ...(s.tabSize === "project" ? { detectIndentation: true } : { detectIndentation: false, tabSize: s.tabSize, insertSpaces: true }),
    wordWrap: s.isWordWrap ? ("on" as const) : ("off" as const),
    minimap: { enabled: s.hasMinimap },
  };
}

// app FR-42: the languages « Éditeur de code » names, each with the extensions it is recognised from; the editor
// recognises the others it ships too.
const LANGUAGES: readonly { name: string; extensions: readonly string[] }[] = [
  { name: "TypeScript", extensions: ["ts", "mts", "cts"] },
  { name: "TSX / JSX", extensions: ["tsx", "jsx"] },
  { name: "JavaScript", extensions: ["js", "mjs", "cjs"] },
  { name: "C#", extensions: ["cs", "csx"] },
  { name: "SQL", extensions: ["sql"] },
  { name: "HTML", extensions: ["html", "htm"] },
  { name: "CSS / SCSS", extensions: ["css", "scss"] },
  { name: "JSON", extensions: ["json", "jsonc"] },
  { name: "YAML", extensions: ["yml", "yaml"] },
  { name: "Markdown", extensions: ["md", "markdown"] },
  { name: "Shell / PowerShell", extensions: ["sh", "bash", "zsh", "ps1", "psm1", "psd1"] },
  { name: "Python", extensions: ["py"] },
];
export const NAMED_LANGUAGES: readonly string[] = LANGUAGES.map((l) => l.name);
// monaco-editor 0.58 ships 82 languages; the named ones cover 13 of them (TSX counts as TypeScript).
export const OTHER_LANGUAGES = 69;

// The named language a file's extension gives, null for any other (the editor then names it itself).
export function languageNameOf(path: string): string | null {
  const name = path.split(/[\\/]/).pop() ?? path;
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return null;
  const extension = name.slice(dot + 1).toLowerCase();
  return LANGUAGES.find((l) => l.extensions.includes(extension))?.name ?? null;
}
