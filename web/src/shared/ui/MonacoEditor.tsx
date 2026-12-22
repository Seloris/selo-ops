import { DiffEditor, Editor, loader, type Monaco } from "@monaco-editor/react";
import * as monaco from "monaco-editor/editor/editor.api";
import "monaco-editor/features/register.all";
import "monaco-editor/languages/definitions/register.all";
import "monaco-editor/languages/features/json/register";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import JsonWorker from "monaco-editor/languages/features/json/json.worker?worker";
import { initVimMode } from "monaco-vim";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { languageNameOf, monacoOptionsOf, monacoThemeOf } from "../lib/codeEditor.ts";
import { t } from "../lib/i18n/index.ts";
import { useRootTheme } from "../lib/theme.ts";
import type { CodeEditorProps } from "./CodeEditor.tsx";
import { LoadingState } from "./LoadingState.tsx";
import { Segmented } from "./Segmented.tsx";
import styles from "./CodeEditor.module.css";

// The editor itself, loaded only where a CodeEditor shows: Monaco bundled with the app, never from a CDN. Its colours,
// search, folding and multi-cursor only: every language by its tokenizer, JSON's own mode aside, no language service
// (TypeScript's worker alone weighs 7 MB).
self.MonacoEnvironment = {
  getWorker: (_id, label) => (label === "json" ? new JsonWorker() : new EditorWorker()),
};
loader.config({ monaco });

// `settings` BR-36: the two themes Monaco lacks, as their VS Code themes draw them. A theme's colours are its data.
let areThemesDefined = false;
function defineThemes(m: Monaco) {
  if (areThemesDefined) return;
  areThemesDefined = true;
  m.editor.defineTheme("selo-monokai", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "88846f" },
      { token: "string", foreground: "e6db74" },
      { token: "number", foreground: "ae81ff" },
      { token: "keyword", foreground: "f92672" },
      { token: "type", foreground: "66d9ef", fontStyle: "italic" },
      { token: "identifier", foreground: "f8f8f2" },
      { token: "delimiter", foreground: "f8f8f2" },
      { token: "tag", foreground: "f92672" },
      { token: "attribute.name", foreground: "a6e22e" },
    ],
    colors: { "editor.background": "#272822", "editor.foreground": "#f8f8f2", "editor.lineHighlightBackground": "#3e3d32", "editorCursor.foreground": "#f8f8f0", "editor.selectionBackground": "#49483e" },
  });
  m.editor.defineTheme("selo-github-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "8b949e" },
      { token: "string", foreground: "a5d6ff" },
      { token: "number", foreground: "79c0ff" },
      { token: "keyword", foreground: "ff7b72" },
      { token: "type", foreground: "ffa657" },
      { token: "identifier", foreground: "e6edf3" },
      { token: "delimiter", foreground: "e6edf3" },
      { token: "tag", foreground: "7ee787" },
      { token: "attribute.name", foreground: "79c0ff" },
    ],
    colors: { "editor.background": "#0d1117", "editor.foreground": "#e6edf3", "editor.lineHighlightBackground": "#161b22", "editorCursor.foreground": "#e6edf3", "editor.selectionBackground": "#264f78" },
  });
}

// A diff's two columns hold down to this width; Monaco's own 900 px would put them in one whatever « Côte à côte » says. At
// or under it (a phone), one column.
const SIDE_BY_SIDE_MIN = 400;

type CodeEditor = monaco.editor.IStandaloneCodeEditor;

export function MonacoEditor({ path, value, original, settings, isReadOnly = false, marked, label, onChange, diffBar }: CodeEditorProps) {
  const appTheme = useRootTheme();
  const [editor, setEditor] = useState<CodeEditor | null>(null);
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const [languageAlias, setLanguageAlias] = useState<string | null>(null);
  const vimRef = useRef<HTMLDivElement>(null);
  // A diff's models, its own (the path holds this editor's id) and disposed only once the diff editor is: disposed first,
  // as @monaco-editor/react does, the widget warns « TextModel got disposed before DiffEditorWidget model got reset ».
  const diffId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const diffRef = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);
  const onChangeRef = useRef(onChange);
  // Before the diff's own effects put a new `value` in the editor: that change must reach the caller's latest callback, which
  // knows the value as its own, never the one before, which would take it for the person's.
  useLayoutEffect(() => {
    onChangeRef.current = onChange;
  });

  // The edited side: the editor's own, or a diff's modified one; its cursor, language and keys.
  useEffect(() => {
    if (editor === null) return;
    const read = () => {
      const position = editor.getPosition();
      if (position !== null) setCursor({ line: position.lineNumber, column: position.column });
      const id = editor.getModel()?.getLanguageId();
      setLanguageAlias(monaco.languages.getLanguages().find((l) => l.id === id)?.aliases?.[0] ?? id ?? null);
    };
    read();
    const moved = editor.onDidChangeCursorPosition(read);
    const swapped = editor.onDidChangeModel(read);
    return () => {
      moved.dispose();
      swapped.dispose();
    };
  }, [editor]);

  // The marked lines, whole, with a bar in the gutter.
  const markedKey = (marked ?? []).join(",");
  useEffect(() => {
    if (editor === null || markedKey === "") return;
    const decorations = editor.createDecorationsCollection(
      markedKey.split(",").map((line) => ({ range: new monaco.Range(Number(line), 1, Number(line), 1), options: { isWholeLine: true, className: styles.marked, linesDecorationsClassName: styles.markedGutter } })),
    );
    return () => decorations.clear();
  }, [editor, markedKey]);

  useEffect(() => {
    if (editor === null || settings.keys !== "vim") return;
    const vim = initVimMode(editor, vimRef.current);
    return () => vim.dispose();
  }, [editor, settings.keys]);

  // The last effect, so that its cleanup follows the others' and comes before the diff editor's own disposal (a child's): the
  // models leave the widget while its services still live, so that nothing of it reads them once disposed.
  useEffect(
    () => () => {
      const models = diffRef.current?.getModel();
      diffRef.current?.setModel(null);
      queueMicrotask(() => {
        models?.original.dispose();
        models?.modified.dispose();
      });
    },
    [],
  );

  const theme = monacoThemeOf(settings.theme, appTheme);
  const options = { ...monacoOptionsOf(settings), readOnly: isReadOnly, automaticLayout: true, scrollBeyondLastLine: false, ariaLabel: label };
  const loading = <LoadingState>{t("app.editor.loading")}</LoadingState>;

  const bar = original === undefined ? undefined : diffBar;
  return (
    <div className={styles.editor} data-bar={bar === undefined ? undefined : ""}>
      {bar !== undefined && (
        <div className={styles.bar}>
          <span className={styles.tab}>{bar.tab}</span>
          <span className={styles.spacer} />
          <Segmented
            label={bar.label}
            value={settings.diff}
            onChange={bar.onChange}
            options={[
              { value: "side-by-side", label: bar.sideLabel },
              { value: "inline", label: bar.inlineLabel },
            ]}
          />
        </div>
      )}
      <div className={styles.surface}>
        {original === undefined ? (
          <Editor
            path={path}
            value={value}
            theme={theme}
            options={options}
            loading={loading}
            beforeMount={defineThemes}
            onMount={(e) => setEditor(e)}
            onChange={(next) => onChangeRef.current?.(next ?? "")}
          />
        ) : (
          <DiffEditor
            original={original}
            modified={value}
            originalModelPath={`diff-${diffId}/original/${path}`}
            modifiedModelPath={`diff-${diffId}/${path}`}
            keepCurrentOriginalModel
            keepCurrentModifiedModel
            theme={theme}
            options={{ ...options, originalEditable: false, renderSideBySide: settings.diff === "side-by-side", renderSideBySideInlineBreakpoint: SIDE_BY_SIDE_MIN }}
            loading={loading}
            beforeMount={defineThemes}
            onMount={(diff) => {
              diffRef.current = diff;
              const modified = diff.getModifiedEditor();
              modified.onDidChangeModelContent(() => onChangeRef.current?.(modified.getValue()));
              setEditor(modified);
            }}
          />
        )}
      </div>
      <div className={styles.status}>
        {settings.keys === "vim" && <div ref={vimRef} className={styles.vim} />}
        <span className={styles.spacer} />
        <span>{t("app.editor.cursor", cursor)}</span>
        <span>{languageNameOf(path) ?? languageAlias ?? t("app.editor.plainText")}</span>
        <span>{t(`app.editor.theme.${settings.theme}`)}</span>
      </div>
    </div>
  );
}
