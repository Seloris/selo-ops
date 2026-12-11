import { useMemo } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Checkbox } from "../../../shared/ui/Checkbox.tsx";
import { wikiTitleOf, withWikiLinks } from "./lifeView.ts";
import styles from "./NoteMarkdown.module.css";

const PLUGINS = [remarkGfm];

// A note is the person's own text, still rendered without raw HTML: a link opens only a web or mail address, or a note.
const safeUrl = (url: string) => (url.startsWith("#wiki:") || /^(https?:|mailto:)/i.test(url) ? url : "");

// `life-note` FR-01: a note's markdown, its boxes `- [ ]` checkable in place, a `[[lien]]` in the LifeOS colour opening its
// note, dashed when none has that title.
export function NoteMarkdown({
  text,
  hasNote,
  isBusy,
  onWiki,
  onToggleTask,
}: {
  text: string;
  hasNote(title: string): boolean;
  isBusy: boolean;
  onWiki(title: string): void;
  // The box's line in the text, 1-based.
  onToggleTask(line: number): void;
}) {
  const components = useMemo<Components>(
    () => ({
      a: ({ href, children }) => {
        const title = href ? wikiTitleOf(href) : null;
        if (title !== null) {
          const exists = hasNote(title);
          return (
            <button type="button" className={exists ? styles.wiki : `${styles.wiki} ${styles.missing}`} title={t(exists ? "life.note.wikiOpen" : "life.note.wikiCreate")} onClick={() => onWiki(title)}>
              {children}
            </button>
          );
        }
        return href ? (
          <a href={href} target="_blank" rel="noopener noreferrer">
            {children}
          </a>
        ) : (
          <span>{children}</span>
        );
      },
      // The task's box is drawn by its item, which knows its line.
      input: () => null,
      li: ({ node, className, children }) => {
        // A loose list puts the box inside the item's first paragraph.
        const first = node?.children.find((c) => c.type === "element");
        const box = [...(node?.children ?? []), ...(first?.type === "element" && first.tagName === "p" ? first.children : [])].find((c) => c.type === "element" && c.tagName === "input");
        const line = node?.position?.start.line;
        if (!className?.includes("task-list-item") || box?.type !== "element" || line === undefined) return <li className={className}>{children}</li>;
        const isChecked = box.properties.checked === true;
        return (
          <li className={isChecked ? `${styles.task} ${styles.taskDone}` : styles.task}>
            <Checkbox checked={isChecked} disabled={isBusy} aria-label={t(isChecked ? "life.note.uncheckTask" : "life.note.checkTask")} onChange={() => onToggleTask(line)} />
            <span>{children}</span>
          </li>
        );
      },
      img: ({ alt }) => <span>{alt}</span>,
    }),
    [hasNote, isBusy, onWiki, onToggleTask],
  );
  return (
    <div className={styles.markdown}>
      <Markdown remarkPlugins={PLUGINS} components={components} urlTransform={safeUrl}>
        {withWikiLinks(text)}
      </Markdown>
    </div>
  );
}
