import { memo, useState, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { copyText } from "../../../shared/lib/clipboard.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { CheckIcon, CommitIcon, CopyIcon, PromptIcon } from "../../../shared/ui/icons.tsx";
import { highlight } from "./highlight.ts";
import { ArtifactLink } from "./ArtifactLink.tsx";
import { isArtifactHref, safeHref, splitShapes, type DoneShape } from "./markdownShapes.ts";
import { SessionRefChip, SessionRefText, TicketRefLink } from "./SessionRefText.tsx";
import { markRefs } from "./sessionRefs.ts";
import styles from "./MessageMarkdown.module.css";

// sessions-live FR-85: a message of Claude as Markdown, and selo's shapes as their own. The transcript is untrusted
// text: react-markdown builds React elements and drops raw HTML (no HTML plugin), and a link opens only a web or mail address.
// Memoized: the page re-renders every second, and a message only changes with its text.
export const MessageMarkdown = memo(function MessageMarkdown({ text }: { text: string }) {
  return (
    <div className={styles.markdown}>
      {splitShapes(text).map((shape, i) =>
        shape.kind === "markdown" ? (
          <Markdown key={i} remarkPlugins={PLUGINS} components={COMPONENTS} urlTransform={(url) => safeHref(url) ?? ""}>
            {shape.text}
          </Markdown>
        ) : shape.kind === "status" ? (
          <p key={i} className={styles.status}>
            <span className={styles.statusKey}>{t("sessions.markdown.status")}</span>
            <SessionRefText text={shape.text} />
          </p>
        ) : shape.kind === "commit" ? (
          <div key={i} className={styles.commit}>
            <div className={styles.blockHead}>
              <CommitIcon />
              <span>{t("sessions.markdown.commit")}</span>
              <CopyButton text={shape.message} />
            </div>
            <pre className={styles.commitText}>{shape.message}</pre>
          </div>
        ) : (
          <DoneCard key={i} done={shape} />
        ),
      )}
    </div>
  );
});

// The done footer: its recap, its commits and its next steps.
function DoneCard({ done }: { done: DoneShape }) {
  return (
    <div className={styles.done}>
      <div className={styles.doneHead}>
        <CheckIcon />
        {t("sessions.markdown.done")}
      </div>
      {done.recap && (
        <p className={styles.recap}>
          <SessionRefText text={done.recap} />
        </p>
      )}
      {done.commits.length > 0 && (
        <ul className={styles.doneList}>
          {done.commits.map((c) => (
            <li key={c.hash}>
              <span className={styles.hash}>{c.hash}</span> {c.subject}
              {c.where && <span className={styles.muted}> · {c.where.replaceAll("`", "")}</span>}
            </li>
          ))}
        </ul>
      )}
      {done.changelog && <p className={styles.muted}>{done.changelog}</p>}
      {done.next.length > 0 && (
        <ul className={styles.doneList}>
          {done.next.map((n, i) => (
            <li key={i} className={styles.next}>
              <PromptIcon />
              <span>
                {n.summary}
                {n.prompt && <code className={styles.prompt}>{n.prompt}</code>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// A code block: its language, « Copier », and its code coloured.
function CodeBlock({ language, code }: { language: string | null; code: string }) {
  return (
    <div className={styles.code}>
      <div className={styles.blockHead}>
        <span className={styles.lang}>{language ?? t("sessions.markdown.code")}</span>
        <CopyButton text={code} />
      </div>
      <pre className={styles.pre}>
        <code>
          {highlight(code, language).map((token, i) => (token.kind ? <span key={i} className={styles[token.kind]}>{token.text}</span> : token.text))}
        </code>
      </pre>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [isCopied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={styles.copy}
      onClick={() =>
        void copyText(text).then((ok) => {
          setCopied(ok);
          if (ok) window.setTimeout(() => setCopied(false), 1500);
        })
      }
    >
      {isCopied ? <CheckIcon /> : <CopyIcon />}
      {t(isCopied ? "sessions.markdown.copied" : "sessions.actions.copy")}
    </button>
  );
}

const textOf = (children: ReactNode): string => (Array.isArray(children) ? children.map(textOf).join("") : typeof children === "string" || typeof children === "number" ? String(children) : "");

const remarkSessionRefs = () => markRefs;
const PLUGINS = [remarkGfm, remarkSessionRefs];

const COMPONENTS: Components = {
  // A fenced block reaches `code` inside `pre`: the block is drawn here, its language from its class.
  pre: ({ children }) => {
    const child = Array.isArray(children) ? children[0] : children;
    const props = (child as { props?: { className?: string; children?: ReactNode } } | null)?.props;
    const language = /language-([\w+#-]+)/.exec(props?.className ?? "")?.[1] ?? null;
    return <CodeBlock language={language} code={textOf(props?.children).replace(/\n$/, "")} />;
  },
  code: ({ children }) => <code className={styles.inline}>{children}</code>,
  // sessions-live FR-161: a session id marked by `markRefs`, as its chip, else as written (inline code kept as code).
  span: ({ children, ...props }) => {
    // FR-181: a ticket's « #n » marked by `markRefs`, as its link.
    const ticket = (props as Record<string, unknown>)["data-ticket-ref"];
    if (typeof ticket === "string") return <TicketRefLink text={textOf(children)} id={Number(ticket)} />;
    const ref = (props as Record<string, unknown>)["data-session-ref"];
    if (typeof ref !== "string") return <span>{children}</span>;
    return <SessionRefChip text={ref} fallback={(props as Record<string, unknown>)["data-code"] === "true" ? <code className={styles.inline}>{ref}</code> : ref} />;
  },
  a: ({ href, children }) =>
    href && isArtifactHref(href) ? (
      <ArtifactLink href={href}>{children}</ArtifactLink>
    ) : href ? (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  table: ({ children }) => (
    <div className={styles.tableWrap}>
      <table>{children}</table>
    </div>
  ),
  img: ({ alt }) => <span>{alt}</span>,
  // A GFM task box, shown never toggled, drawn like the skin's checkbox.
  input: ({ checked }) => (
    <span className={`${styles.task} ${checked ? styles.taskDone : ""}`} role="img" aria-label={t(checked ? "sessions.markdown.taskDone" : "sessions.markdown.taskOpen")}>
      {checked && <CheckIcon />}
    </span>
  ),
};
