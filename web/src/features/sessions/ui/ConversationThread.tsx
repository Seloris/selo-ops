import { useContext, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { bugsNotedIn, type Bug } from "../../bugs/ui/bugView.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { ChevronDownIcon, ChevronRightIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import type { DevLaunch, DevLaunchDefaults } from "../../workbench/ui/devLaunch.ts";
import { DevLaunchButton } from "../../workbench/ui/DevLaunchButton.tsx";
import type { ConversationMessage, ConversationPart } from "../data/conversation.ts";
import type { ConversationThread as Thread } from "../data/useConversationQuery.ts";
import { AttachmentPreview } from "./Attachments.tsx";
import { bugTicketsUnder, condenseMessages, groupTools, launchOf, pasteLineCount, rowsOf, type Launch, type ToolPart } from "./conversationText.ts";
import { MessageMarkdown } from "./MessageMarkdown.tsx";
import { ReceivedRow, type OpenReceived } from "./ReceivedMessages.tsx";
import { SessionRefsContext, SessionRefText } from "./SessionRefText.tsx";
import { seloOpsLabel, toolTarget } from "./seloOpsTools.ts";
import { runTimeText } from "./usage.ts";
import styles from "./ConversationThread.module.css";

// How close to its bottom the person counts as reading the newest message.
const BOTTOM_PX = 32;
const isAtBottom = (box: HTMLElement) => box.scrollHeight - box.scrollTop - box.clientHeight < BOTTOM_PX;
// sessions-live FR-70: the tool calls shown under a reply before « + N autres appels ».
const SHOWN_TOOLS = 3;

// sessions-live FR-107: the bug list and the direct fix, for the bug monitor's and an analysis session's thread only.
export interface BugFixes {
  bugs: readonly Bug[];
  // Why an « ouvert » bug's fix cannot start now (`sessions-live` FR-60, no Selo Ops project); null when it can.
  blockTextOf: (bug: Bug) => string | null;
  // A hand-off under way: every button waits.
  isPending: boolean;
  // The fix handed to Selo Ops' dev agent (`dev-agent` BR-10).
  onFix: (bug: Bug, launch: DevLaunch | undefined) => void;
  // `workbench` FR-53: the presets of the fix button's menu.
  launchDefaults: DevLaunchDefaults | undefined;
}

// sessions-live FR-152: a research's bug tickets, each opened on the Dashboard Projet as its ticket at the top is (FR-145).
export interface BugTickets {
  tickets: readonly { id: number; title: string }[];
  onOpen: (id: number) => void;
}

// sessions-live FR-151: the messages queued for the session, each with its « Annuler ».
export interface QueuedReplies {
  items: readonly { id: string; prompt: string; attachments: readonly string[] }[];
  // The message being cancelled: its button waits.
  cancellingId: string | null;
  // The queue could not be read: said under the thread, never an empty queue.
  isError: boolean;
  onCancel: (id: string) => void;
  // « Envoyer maintenant »: every queued message goes at once, the turn interrupted; the buttons wait meanwhile.
  isSending: boolean;
  // sessions-live FR-236: the turn is being cut: « Envoyer maintenant » waits.
  isInterrupting?: boolean;
  onSendNow: () => void;
}

// FR-151: each queued message as one of the person's, marked « En attente », with its « Annuler ».
export function QueuedList({ queued }: { queued: QueuedReplies }) {
  return (
    <>
      {queued.isError && <p className={styles.muted}>{t("sessions.queue.unreadable")}</p>}
      {queued.items.length > 0 && (
        <ol className={styles.messages} aria-label={t("sessions.queue.label")}>
          {queued.items.map((item) => (
            <li key={item.id} className={`${styles.message} ${styles.person} ${styles.queued}`}>
              <div className={styles.head}>
                <b>{t("sessions.conversation.person")}</b>
                <span className={styles.muted}>{t("sessions.queue.pending")}</span>
              </div>
              <p className={styles.text}>
                <SessionRefText text={item.prompt} />
              </p>
              {item.attachments.length > 0 && <span className={styles.muted}>{tn("sessions.queue.files", item.attachments.length)}</span>}
              <div className={styles.queuedFoot}>
                <Button size="sm" variant="quiet" disabled={queued.isSending || queued.cancellingId === item.id} onClick={() => queued.onCancel(item.id)}>
                  {t("sessions.queue.cancel")}
                </Button>
                <Button size="sm" variant="quiet" disabled={queued.isSending || queued.isInterrupting} title={t("sessions.queue.sendNowTitle")} onClick={queued.onSendNow}>
                  {queued.isSending ? t("sessions.reply.sending") : t("sessions.queue.sendNow")}
                </Button>
              </div>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

// sessions-live FR-171, FR-172: what a question sheet's discussion adds to a message shown, by its offset: in its head (its
// points' numbers), and under it (its conclusions, an unreadable one).
export interface MessageExtras {
  head: (offset: number) => ReactNode;
  below: (offset: number) => ReactNode;
}

// sessions-live FR-67 to FR-70: the session's transcript as a read-only thread, oldest first, scrolling inside its tab.
export function ConversationThread({
  thread,
  now,
  bugFixes,
  bugTickets,
  queued,
  extras,
  isOrchestrator = false,
}: {
  thread: Thread;
  now: number;
  bugFixes?: BugFixes;
  bugTickets?: BugTickets;
  queued?: QueuedReplies;
  extras?: MessageExtras;
  // FR-239: a dev agent too, a replaced one included; any other session's first message shows as it is.
  isOrchestrator?: boolean;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  // FR-68: whether the person reads the bottom, and the newest message they saw there, for the chip of new messages.
  const [isReadingBottom, setReadingBottom] = useState(true);
  const [seenOffset, setSeenOffset] = useState(-1);
  const shown = useRef<{ first: number; height: number } | null>(null);
  // FR-162, FR-163, FR-239: what is unfolded, by message, so that a group growing at either end stays as it was.
  const [open, setOpen] = useState<OpenReceived>({ lines: new Set(), groups: new Set() });
  // Unfolding never scrolls the thread: the height it adds is not a new message to follow.
  const isUnfolding = useRef(false);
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
    else if (before === null || (isReadingBottom && !isUnfolding.current && box.scrollHeight > before.height)) box.scrollTop = box.scrollHeight;
    shown.current = { first, height: box.scrollHeight };
  });
  // FR-19: the dock growing under the thread takes its height, not its bottom, from a person reading there.
  const keptHeight = useRef(0);
  const keepBottom = useEffectEvent((box: HTMLElement) => {
    keptHeight.current = box.clientHeight;
    if (isReadingBottom) box.scrollTop = box.scrollHeight;
  });
  const isThreadShown = thread.error === null && !thread.isLoading && thread.isAvailable && messages.length > 0;
  useEffect(() => {
    const box = scroller.current;
    if (!box || !isThreadShown) return;
    const observer = new ResizeObserver(() => keepBottom(box));
    observer.observe(box);
    return () => observer.disconnect();
  }, [isThreadShown]);
  if (thread.error !== null) return <div className={styles.notice}><ErrorMessage>{thread.error}</ErrorMessage></div>;
  if (thread.isLoading) return <div className={styles.notice}><LoadingState>{t("sessions.conversation.loading")}</LoadingState></div>;
  // FR-151: the queued messages show whatever the transcript gives.
  if (!thread.isAvailable || messages.length === 0)
    return (
      <div className={styles.notice}>
        <p className={styles.muted}>{t(thread.isAvailable ? "sessions.conversation.empty" : "sessions.conversation.unavailable")}</p>
        {queued && <QueuedList queued={queued} />}
      </div>
    );
  // FR-70: a run of tool calls reads as one message.
  const shownMessages = condenseMessages(messages);
  // FR-239: only the transcript's own first message is a launch.
  const launch = thread.hasOlder ? null : launchOf(shownMessages, isOrchestrator);
  const noted = bugFixes === undefined ? null : bugsNotedIn(shownMessages, bugFixes.bugs);
  const reported = bugTickets === undefined ? null : bugTicketsUnder(shownMessages, bugTickets.tickets);
  const changeOpen = (next: OpenReceived) => {
    isUnfolding.current = true;
    flushSync(() => setOpen(next));
    isUnfolding.current = false;
    // No scroll event tells that the bottom moved away, or came back.
    const box = scroller.current;
    if (!box) return;
    const isBottom = isAtBottom(box);
    if (isReadingBottom || isBottom) setSeenOffset(messages[messages.length - 1]?.offset ?? -1);
    setReadingBottom(isBottom);
  };
  const toggleLaunch = (offset: number) => {
    const lines = new Set(open.lines);
    if (!lines.delete(offset)) lines.add(offset);
    changeOpen({ ...open, lines });
  };
  const unseen = isReadingBottom ? 0 : shownMessages.filter((m) => m.offset > seenOffset).length;
  return (
    <div className={styles.wrap}>
    <div
      ref={scroller}
      className={styles.thread}
      onScroll={(event) => {
        const box = event.currentTarget;
        // Resized since: the observer answers for it, this is not the person leaving the bottom.
        if (box.clientHeight !== keptHeight.current) return;
        const isBottom = isAtBottom(box);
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
        {rowsOf(shownMessages).map((row) => {
          if ("received" in row) return <ReceivedRow key={`received-${row.received[0]?.offset}`} messages={row.received} now={now} open={open} onOpenChange={changeOpen} />;
          const m = row.message;
          return (
            <Message
              key={m.offset}
              message={launch?.offset === m.offset ? { ...m, parts: launch.parts } : m}
              now={now}
              head={extras?.head(m.offset)}
            >
              {launch?.offset === m.offset && <LaunchLine launch={launch} isOpen={open.lines.has(m.offset)} onToggle={() => toggleLaunch(m.offset)} />}
              {extras?.below(m.offset)}
              {bugFixes && noted?.get(m.offset)?.map((bug) => <BugFix key={bug.id} bug={bug} fixes={bugFixes} />)}
              {bugTickets &&
                reported?.get(m.offset)?.map((ticket) => (
                  <div key={ticket.id} className={styles.bugFix}>
                    <Button size="sm" onClick={() => bugTickets.onOpen(ticket.id)}>
                      {t("sessions.conversation.bugTicket", { id: ticket.id })}
                    </Button>
                  </div>
                ))}
            </Message>
          );
        })}
      </ol>
      {queued && <QueuedList queued={queued} />}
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

function Message({ message, now, head, children }: { message: ConversationMessage; now: number; head?: ReactNode; children?: ReactNode }) {
  const isPerson = message.role === "person";
  return (
    <li className={`${styles.message} ${isPerson ? styles.person : styles.claude}`}>
      <div className={styles.head}>
        <b>{t(isPerson ? "sessions.conversation.person" : "sessions.conversation.claude")}</b>
        {message.at && <span className={styles.muted}>{runTimeText(message.at, now)}</span>}
        {head}
      </div>
      {isPerson ? message.parts.map((part, i) => <Part key={i} part={part} />) : <ClaudeParts parts={message.parts} />}
      {children}
    </li>
  );
}

// FR-239: a launch's line in place of Selo Ops' instructions, folded as a paste.
function LaunchLine({ launch, isOpen, onToggle }: { launch: Launch; isOpen: boolean; onToggle: () => void }) {
  return (
    <div>
      <button type="button" className={styles.toggle} aria-expanded={isOpen} onClick={onToggle}>
        {isOpen ? <ChevronDownIcon /> : <ChevronRightIcon />}
        {t(`sessions.conversation.launch.${launch.kind}`)}
      </button>
      {isOpen && <pre className={styles.pastedText}>{launch.prompt}</pre>}
    </div>
  );
}

// FR-107: an « ouvert » bug's « Lancer la correction », which hands its fix to Selo Ops' dev agent; a « lancé » one's
// inactive « Correction lancée ».
function BugFix({ bug, fixes }: { bug: Bug; fixes: BugFixes }) {
  const reasonId = useId();
  const isLaunched = bug.status === "launched";
  const reason = isLaunched ? null : fixes.blockTextOf(bug);
  const isDisabled = isLaunched || reason !== null || fixes.isPending;
  const button = isLaunched ? (
    <Button variant="quiet" size="sm" disabled>
      {t("sessions.conversation.bugFixLaunched")}
    </Button>
  ) : (
    <DevLaunchButton
      label={t("sessions.conversation.bugFix")}
      variant="primary"
      align="start"
      disabled={isDisabled}
      describedBy={reason === null ? undefined : reasonId}
      defaults={fixes.launchDefaults}
      summary={t("workbench.devLaunch.toAgent", { subject: bug.title })}
      onLaunch={(launch) => fixes.onFix(bug, launch)}
    />
  );
  return (
    <div className={styles.bugFix}>
      <span className={styles.bugTitle}>{bug.title}</span>
      {button}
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
  const refs = useContext(SessionRefsContext);
  if (part.kind === "text")
    return (
      <p className={styles.text}>
        <SessionRefText text={part.text} />
      </p>
    );
  if (part.kind === "image") return <span className={styles.image}>{t("sessions.conversation.image")}</span>;
  // FR-69: a file attached from Selo Ops (`session` BR-55), its reference not shown.
  if (part.kind === "attachment") return <AttachmentPreview id={part.id} name={part.name} isImage={part.isImage} />;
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
  // FR-185: a Selo Ops tool named in French after its muted prefix, its target worded.
  const target = toolTarget(part.name, part.target, refs?.resolveProject);
  const seloLabel = seloOpsLabel(part.name);
  const head = (
    <>
      {seloLabel !== null && <span className={styles.seloPrefix}>{t("sessions.seloOps.prefix")}</span>}
      <span className={styles.toolName}>{seloLabel ?? part.name}</span>
      {count > 1 && <span className={styles.repeat}>{t("sessions.conversation.repeat", { count })}</span>}
    </>
  );
  // FR-161: the target's pills are buttons of their own, so the tool's name is the toggle and the target sits beside it.
  return target ? (
    <div className={styles.tool} title={target}>
      <button type="button" className={styles.toolToggle} aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
        {head}
      </button>
      <span className={isOpen ? styles.targetWhole : styles.target} onClick={(e) => e.target === e.currentTarget && setIsOpen(!isOpen)}>
        <SessionRefText text={target} />
      </span>
    </div>
  ) : (
    <div className={styles.tool}>{head}</div>
  );
}
