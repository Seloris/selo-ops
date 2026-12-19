import { lazy, Suspense } from "react";
import type { EditorSettings } from "../lib/codeEditor.ts";
import { t } from "../lib/i18n/index.ts";
import { LoadingState } from "./LoadingState.tsx";
import styles from "./CodeEditor.module.css";

export interface CodeEditorProps {
  // The file's path: its language from its extension, its name in the editor (two editors shown at once take two paths).
  path: string;
  value: string;
  // A diff: the file before, read-only, beside the value or above it in one column (`settings` BR-36 « Différences »).
  original?: string;
  // « Éditeur de code » (`settings` BR-36).
  settings: EditorSettings;
  isReadOnly?: boolean;
  // Lines to mark, 1-based, on the edited side (sessions-live FR-225: the lines the person changed).
  marked?: readonly number[];
  // Its accessible name.
  label: string;
  onChange?(value: string): void;
  // A diff's tab bar: its tab's text and the switch between two columns and one (`settings` BR-36 « Différences »), the
  // value from `settings.diff`.
  diffBar?: { tab: string; label: string; sideLabel: string; inlineLabel: string; onChange(diff: EditorSettings["diff"]): void };
}

const MonacoEditor = lazy(async () => ({ default: (await import("./MonacoEditor.tsx")).MonacoEditor }));

// A code editor as VS Code's (Monaco): the language's colours, search, multi-cursor, folding, the usual keys or Vim's, a
// status bar (line and column, language, theme). Loaded on first show only; it fills the height its parent gives it.
export function CodeEditor(props: CodeEditorProps) {
  return (
    <Suspense
      fallback={
        <div className={styles.editor}>
          <LoadingState>{t("app.editor.loading")}</LoadingState>
        </div>
      }
    >
      <MonacoEditor {...props} />
    </Suspense>
  );
}
