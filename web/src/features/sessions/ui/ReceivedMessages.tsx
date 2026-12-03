import { useContext, type ReactNode } from "react";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { BellIcon, ChevronRightIcon, CloseIcon, LayersIcon, SendIcon, SubagentIcon } from "../../../shared/ui/icons.tsx";
import type { ReceivedMessage } from "../data/conversation.ts";
import { markdownOf, previewOf, type Received } from "./conversationText.ts";
import { MessageMarkdown } from "./MessageMarkdown.tsx";
import { SessionChip, SessionRefsContext, type SessionRefs } from "./SessionRefText.tsx";
import { splitRefs, type SessionRef } from "./sessionRefs.ts";
import { runTimeText } from "./usage.ts";
import styles from "./ReceivedMessages.module.css";

// The offsets of the messages unfolded, and of those whose group is.
export interface OpenReceived {
  lines: ReadonlySet<number>;
  groups: ReadonlySet<number>;
}

interface Props {
  now: number;
  open: OpenReceived;
  onOpenChange: (open: OpenReceived) => void;
}

const ICONS = { report: SubagentIcon, agent: SubagentIcon, session: SendIcon, "selo-ops": BellIcon } as const;

// The API found the session, so the list need not hold it: its title there, else the name it signed with.
const senderSessionOf = ({ sessionId, sender }: ReceivedMessage, refs: SessionRefs | null): SessionRef | null =>
  refs === null || sessionId === null ? null : (refs.resolve(sessionId) ?? { id: sessionId, title: sender ?? sessionId.slice(0, 8) });

function senderText({ kind, sender: name }: ReceivedMessage, isLinked: boolean): string {
  if (kind === "selo-ops") return t("sessions.received.seloOps");
  if (isLinked) return t("sessions.received.sessionLinked");
  if (kind === "report") return name === null ? t("sessions.received.reportUnnamed") : t("sessions.received.report", { name });
  if (kind === "agent") return name === null ? t("sessions.received.agentUnnamed") : t("sessions.received.agent", { name });
  return name === null ? t("sessions.received.sessionUnnamed") : t("sessions.received.session", { name });
}

// A sender in a group's line.
const shortSenderText = (received: ReceivedMessage, refs: SessionRefs | null): string =>
  received.kind === "selo-ops" ? t("sessions.received.seloOpsShort") : (senderSessionOf(received, refs)?.title ?? received.sender ?? t(received.kind === "session" ? "sessions.received.otherSession" : "sessions.received.subagent"));

const withChange = (set: ReadonlySet<number>, offsets: readonly number[], isIn: boolean): Set<number> => {
  const next = new Set(set);
  for (const offset of offsets) {
    if (isIn) next.add(offset);
    else next.delete(offset);
  }
  return next;
};

// sessions-live FR-162, FR-163: the messages the person did not type that follow each other: one line, or a group's.
export function ReceivedRow({ messages, now, open, onOpenChange }: Props & { messages: Received[] }) {
  const refs = useContext(SessionRefsContext);
  const [first] = messages;
  const last = messages[messages.length - 1];
  if (first === undefined || last === undefined) return null;
  if (messages.length === 1) return <ReceivedLine message={first} now={now} open={open} onOpenChange={onOpenChange} />;
  const offsets = messages.map((m) => m.offset);
  // A line the person reads stays in sight when its group forms around it.
  const isOpen = offsets.some((offset) => open.groups.has(offset) || open.lines.has(offset));
  const failed = messages.filter((m) => m.received.isFailed).length;
  const times = [...new Set([first.at, last.at].flatMap((at) => (at === null ? [] : [runTimeText(at, now)])))];
  return (
    <Fold
      icon={<LayersIcon />}
      title={tn("sessions.received.group", messages.length)}
      failed={failed === 0 ? null : tn("sessions.received.failed", failed)}
      time={times.join(" – ")}
      preview={[...new Set(messages.map((m) => shortSenderText(m.received, refs)))].join(", ")}
      isOpen={isOpen}
      onToggle={() => onOpenChange({ lines: isOpen ? withChange(open.lines, offsets, false) : open.lines, groups: withChange(open.groups, offsets, !isOpen) })}
    >
      <ol className={styles.group}>
        {messages.map((m) => (
          <ReceivedLine key={m.offset} message={m} now={now} open={open} onOpenChange={(next) => onOpenChange({ ...next, groups: withChange(next.groups, offsets, true) })} />
        ))}
      </ol>
    </Fold>
  );
}

function ReceivedLine({ message: { offset, at, received }, now, open, onOpenChange }: Props & { message: Received }) {
  const refs = useContext(SessionRefsContext);
  const session = senderSessionOf(received, refs);
  const Icon = ICONS[received.kind];
  const isOpen = open.lines.has(offset);
  const preview = splitRefs(previewOf(received)).map((piece) => (piece.isRef ? (refs?.resolve(piece.text)?.title ?? piece.text) : piece.text));
  return (
    <Fold
      icon={<Icon />}
      title={senderText(received, session !== null)}
      chip={session && refs && <SessionChip session={session} onOpen={refs.onOpen} />}
      failed={received.isFailed ? t("sessions.received.failed") : null}
      time={at === null ? "" : runTimeText(at, now)}
      preview={preview.join("")}
      isOpen={isOpen}
      onToggle={() => onOpenChange({ ...open, lines: withChange(open.lines, [offset], !isOpen) })}
    >
      <div className={styles.text}>
        <MessageMarkdown text={markdownOf(received)} />
        {received.frame !== "" && (
          <div className={styles.frame}>
            <b>{t("sessions.received.frame")}</b>
            <p>{received.frame}</p>
          </div>
        )}
      </div>
    </Fold>
  );
}

// One discreet line: the button that unfolds it, the sender's chip beside it, never inside; a click anywhere on the line
// toggles it, the button's own (the keyboard's too) bubbling there.
function Fold({ icon, title, chip, failed, time, preview, isOpen, onToggle, children }: { icon: ReactNode; title: string; chip?: ReactNode; failed: string | null; time: string; preview: string; isOpen: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <li className={`${styles.received} ${isOpen ? styles.isOpen : ""}`}>
      <div className={`${styles.line} ${chip ? styles.hasChip : ""}`} onClick={onToggle}>
        <button type="button" className={styles.toggle} aria-expanded={isOpen} title={title}>
          <span className={styles.chevron}>
            <ChevronRightIcon />
          </span>
          {icon}
          <span className={styles.title}>{title}</span>
        </button>
        {chip && (
          <span className={styles.chip} onClick={(event) => event.stopPropagation()}>
            {chip}
          </span>
        )}
        {failed !== null && (
          <span className={styles.failed}>
            <CloseIcon />
            {failed}
          </span>
        )}
        <span className={styles.rest}>
          <span className={styles.time}>{time}</span>
          <span className={styles.preview}>{preview}</span>
        </span>
      </div>
      {isOpen && children}
    </li>
  );
}
