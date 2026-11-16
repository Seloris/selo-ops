import { useLayoutEffect, useRef, useState } from "react";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { ChevronDownIcon, ChevronRightIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import type { ConversationMessage, ConversationPart } from "../data/conversation.ts";
import type { ConversationThread as Thread } from "../data/useConversationQuery.ts";
import { pasteLineCount } from "./conversationText.ts";
import { runTimeText } from "./usage.ts";
import styles from "./ConversationThread.module.css";

// How close to its bottom the person counts as reading the newest message.
const BOTTOM_PX = 32;

// sessions-live FR-67 to FR-70: the session's transcript as a read-only thread, oldest first, scrolling inside the section.
export function ConversationThread({ thread, now }: { thread: Thread; now: number }) {
  const scroller = useRef<HTMLDivElement>(null);
  const isAtBottom = useRef(true);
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
    else if (before === null || (isAtBottom.current && box.scrollHeight > before.height)) box.scrollTop = box.scrollHeight;
    shown.current = { first, height: box.scrollHeight };
  });
  if (thread.error !== null) return <ErrorMessage>{thread.error}</ErrorMessage>;
  if (thread.isLoading) return <LoadingState>{t("sessions.conversation.loading")}</LoadingState>;
  if (!thread.isAvailable) return <p className={styles.muted}>{t("sessions.conversation.unavailable")}</p>;
  if (messages.length === 0) return <p className={styles.muted}>{t("sessions.conversation.empty")}</p>;
  return (
    <div
      ref={scroller}
      className={styles.thread}
      onScroll={(event) => {
        const box = event.currentTarget;
        isAtBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < BOTTOM_PX;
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
        {messages.map((m) => (
          <Message key={m.offset} message={m} now={now} />
        ))}
      </ol>
    </div>
  );
}

function Message({ message, now }: { message: ConversationMessage; now: number }) {
  const isPerson = message.role === "person";
  return (
    <li className={`${styles.message} ${isPerson ? styles.person : styles.claude}`}>
      <div className={styles.head}>
        <b>{t(isPerson ? "sessions.conversation.person" : "sessions.conversation.claude")}</b>
        {message.at && <span className={styles.muted}>{runTimeText(message.at, now)}</span>}
      </div>
      {message.parts.map((part, i) => (
        <Part key={i} part={part} />
      ))}
    </li>
  );
}

// A paste and a tool line fold and unfold on a tap; the rest shows as it is.
function Part({ part }: { part: ConversationPart }) {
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
