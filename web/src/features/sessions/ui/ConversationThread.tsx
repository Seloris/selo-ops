import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { bugsNotedIn, type Bug } from "../../bugs/ui/bugView.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Dropdown, DropdownItem } from "../../../shared/ui/Dropdown.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { ChevronDownIcon, ChevronRightIcon, PlusIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import type { ConversationMessage, ConversationPart } from "../data/conversation.ts";
import type { ConversationThread as Thread } from "../data/useConversationQuery.ts";
import { condenseMessages, groupTools, pasteLineCount, type ToolPart } from "./conversationText.ts";
import { MessageMarkdown } from "./MessageMarkdown.tsx";
import { runTimeText } from "./usage.ts";
import styles from "./ConversationThread.module.css";

// How close to its bottom the person counts as reading the newest message.
const BOTTOM_PX = 32;
// sessions-live FR-70: the tool calls shown under a reply before « + N autres appels ».
const SHOWN_TOOLS = 3;

// sessions-live FR-107: the bug list and the direct fix, for the bug monitor's and an analysis session's thread only.
export interface BugFixes {
  bugs: readonly Bug[];
  // Why an « ouvert » bug's fix cannot start now (`sessions-live` FR-60, no Selo Ops project); null when it can.
  blockText: string | null;
  // A fix under way, until the list reads its bug « lancé »: every button waits.
  isPending: boolean;
  onFix: (bug: Bug) => void;
  // « Ouvrir dans Nouvelle session… »: the fix in the « Nouvelle session » window, to review before it starts.
  onOpenFix: (bug: Bug) => void;
}

// sessions-live FR-67 to FR-70: the session's transcript as a read-only thread, oldest first, scrolling inside its tab.
export function ConversationThread({ thread, now, bugFixes }: { thread: Thread; now: number; bugFixes?: BugFixes }) {
  const scroller = useRef<HTMLDivElement>(null);
  // FR-68: whether the person reads the bottom, and the newest message they saw there, for the chip of new messages.
  const [isReadingBottom, setReadingBottom] = useState(true);
  const [seenOffset, setSeenOffset] = useState(-1);
  const shown = useRef<{ first: number; height: number } | null>(null);
  const { messages } = thread;
  // FR-68: opens on the newest message, follows what grows below while the person is at the bottom, and keeps what they
  // read in place when older messages arrive above it. After every render: a notice that replaced the thread for a read
  // drops what was shown, so the thread opens on its newest message again.
  useLayoutEffect(() => {
    const box = scroller.current;
    const first = messages[0]?.offset;
    if (!box || first === undefined) {
      shown.current = null;
      return;
    }
    const before = shown.current;
    if (before !== null && first < before.first) box.scrollTop += box.scrollHeight - before.height;
    else if (before === null || (isReadingBottom && box.scrollHeight > before.height)) box.scrollTop = box.scrollHeight;
    shown.current = { first, height: box.scrollHeight };
  });
  if (thread.error !== null) return <div className={styles.notice}><ErrorMessage>{thread.error}</ErrorMessage></div>;
  if (thread.isLoading) return <div className={styles.notice}><LoadingState>{t("sessions.conversation.loading")}</LoadingState></div>;
  if (!thread.isAvailable) return <p className={`${styles.notice} ${styles.muted}`}>{t("sessions.conversation.unavailable")}</p>;
  if (messages.length === 0) return <p className={`${styles.notice} ${styles.muted}`}>{t("sessions.conversation.empty")}</p>;
  // FR-70: a run of tool calls reads as one message.
  const shownMessages = condenseMessages(messages);
  const noted = bugFixes === undefined ? null : bugsNotedIn(shownMessages, bugFixes.bugs);
  const unseen = isReadingBottom ? 0 : shownMessages.filter((m) => m.offset > seenOffset).length;
  return (
    <div className={styles.wrap}>
    <div
      ref={scroller}
      className={styles.thread}
      onScroll={(event) => {
        const box = event.currentTarget;
        const isBottom = box.scrollHeight - box.scrollTop - box.clientHeight < BOTTOM_PX;
        setReadingBottom(isBottom);
        if (isBottom) setSeenOffset(messages[messages.length - 1]?.offset ?? -1);
      }}
    >
      {thread.hasOlder && (
        <div className={styles.older}>
          <Button size="sm" variant="quiet" disabled={thread.isLoadingOlder} onClick={thread.loadOlder}>
            {t("sessions.conversation.older")}
          </Button>
        </div>
      )}
      <ol className={styles.messages}>
        {shownMessages.map((m) => (
          <Message key={m.offset} message={m} now={now}>
            {bugFixes && noted?.get(m.offset)?.map((bug) => <BugFix key={bug.id} bug={bug} fixes={bugFixes} />)}
          </Message>
        ))}
      </ol>
    </div>
      {unseen > 0 && (
        <button type="button" className={styles.newChip} onClick={() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight })}>
          <ChevronDownIcon />
          {tn("sessions.conversation.new", unseen)}
        </button>
      )}
    </div>
  );
}

function Message({ message, now, children }: { message: ConversationMessage; now: number; children?: ReactNode }) {
  const isPerson = message.role === "person";
  return (
    <li className={`${styles.message} ${isPerson ? styles.person : styles.claude}`}>
      <div className={styles.head}>
        <b>{t(isPerson ? "sessions.conversation.person" : "sessions.conversation.claude")}</b>
        {message.at && <span className={styles.muted}>{runTimeText(message.at, now)}</span>}
      </div>
      {isPerson ? message.parts.map((part, i) => <Part key={i} part={part} />) : <ClaudeParts parts={message.parts} />}
      {children}
    </li>
  );
}

// FR-107: an « ouvert » bug's « Lancer la correction », which starts its fix at once, its chevron opening it in the
// « Nouvelle session » window instead; a « lancé » one's inactive « Correction lancée ».
function BugFix({ bug, fixes }: { bug: Bug; fixes: BugFixes }) {
  const reasonId = useId();
  const [isMenuOpen, setMenuOpen] = useState(false);
  const isLaunched = bug.status === "launched";
  const reason = isLaunched ? null : fixes.blockText;
  const isDisabled = isLaunched || reason !== null || fixes.isPending;
  const button = (
    <Button variant={isLaunched ? "quiet" : "primary"} size="sm" disabled={isDisabled} aria-describedby={reason === null ? undefined : reasonId} onClick={() => fixes.onFix(bug)}>
      {t(isLaunched ? "sessions.conversation.bugFixLaunched" : "sessions.conversation.bugFix")}
    </Button>
  );
  return (
    <div className={styles.bugFix}>
      <span className={styles.bugTitle}>{bug.title}</span>
      {isLaunched ? (
        button
      ) : (
        <span className={styles.split}>
          {button}
          <Dropdown
            trigger={null}
            triggerLabel={t("sessions.conversation.bugFixMore")}
            size="sm"
            align="end"
            disabled={isDisabled}
            isOpen={isMenuOpen && !isDisabled}
            onToggle={() => setMenuOpen((open) => !open)}
            onClose={() => setMenuOpen(false)}
            closeLabel={t("sessions.conversation.bugFixClose")}
            panelLabel={t("sessions.conversation.bugFixMenu")}
          >
            <DropdownItem
              icon={<PlusIcon />}
              label={t("sessions.conversation.bugFixOpen")}
              hint={t("sessions.conversation.bugFixOpenHint")}
              onSelect={() => {
                setMenuOpen(false);
                fixes.onOpenFix(bug);
              }}
            />
          </Dropdown>
        </span>
      )}
      {reason !== null && (
        <span id={reasonId} className={styles.bugReason}>
          {reason}
        </span>
      )}
    </div>
  );
}

// FR-70, FR-85: Claude's text as Markdown, its consecutive text parts as one, then its tool calls under it, the same call
// in a row on one line with « ×N », the first three lines shown and the others behind « + N autres appels ».
function ClaudeParts({ parts }: { parts: ConversationPart[] }) {
  const [isAllTools, setAllTools] = useState(false);
  const blocks: (ConversationPart | { kind: "markdown"; text: string })[] = [];
  for (const part of parts) {
    if (part.kind === "tool") continue;
    const last = blocks[blocks.length - 1];
    if (part.kind === "text" && last?.kind === "markdown") last.text += `\n\n${part.text}`;
    else blocks.push(part.kind === "text" ? { kind: "markdown", text: part.text } : part);
  }
  const toolLines = groupTools(parts.filter((p): p is ToolPart => p.kind === "tool"));
  const shownLines = isAllTools ? toolLines : toolLines.slice(0, SHOWN_TOOLS);
  const hiddenCalls = toolLines.slice(shownLines.length).reduce((n, line) => n + line.count, 0);
  return (
    <>
      {blocks.map((block, i) => (block.kind === "markdown" ? <MessageMarkdown key={i} text={block.text} /> : <Part key={i} part={block} />))}
      {toolLines.length > 0 && (
        <div className={styles.tools}>
          {shownLines.map((line, i) => (
            <Part key={i} part={line.tool} count={line.count} />
          ))}
          {hiddenCalls > 0 && (
            <button type="button" className={styles.more} onClick={() => setAllTools(true)}>
              {tn("sessions.conversation.moreTools", hiddenCalls)}
            </button>
          )}
        </div>
      )}
    </>
  );
}

// A paste and a tool line fold and unfold on a tap; the rest shows as it is.
function Part({ part, count = 1 }: { part: ConversationPart; count?: number }) {
  const [isOpen, setIsOpen] = useState(false);
  if (part.kind === "text") return <p className={styles.text}>{part.text}</p>;
  if (part.kind === "image") return <span className={styles.image}>{t("sessions.conversation.image")}</span>;
  if (part.kind === "pasted") {
    return (
      <div className={styles.pasted}>
        <button type="button" className={styles.toggle} aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
          {isOpen ? <ChevronDownIcon /> : <ChevronRightIcon />}
          {tn("sessions.conversation.pasted", pasteLineCount(part.text))}
        </button>
        {isOpen && <pre className={styles.pastedText}>{part.text}</pre>}
      </div>
    );
  }
  const line = (
    <>
      <span className={styles.toolName}>{part.name}</span>
      {count > 1 && <span className={styles.repeat}>{t("sessions.conversation.repeat", { count })}</span>}
      {part.target && <span className={isOpen ? styles.targetWhole : styles.target}>{part.target}</span>}
    </>
  );
  return part.target ? (
    <button type="button" className={styles.tool} aria-expanded={isOpen} title={part.target} onClick={() => setIsOpen(!isOpen)}>
      {line}
    </button>
  ) : (
    <div className={styles.tool}>{line}</div>
  );
}
