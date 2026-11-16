import { t } from "../../../shared/lib/i18n/index.ts";
import { Tag } from "../../../shared/ui/Tag.tsx";
import type { SessionWait } from "../data/sessionView.ts";
import { countdownText, readOnlyReason, timeLeft } from "./waits.ts";
import styles from "./WaitView.module.css";

type Question = NonNullable<SessionWait["questions"]>[number];

// sessions-live FR-73: a question's header as a small tag, then its text. Spans only: the card shows it in its button.
export function QuestionHead({ question }: { question: Question }) {
  return (
    <span className={styles.head}>
      {question.header && <Tag size="sm">{question.header}</Tag>}
      <b className={styles.text}>{question.question}</b>
    </span>
  );
}

// sessions-live FR-74: the time left while the wait is open, else why it takes no answer here.
export function WaitStatus({ wait, now }: { wait: SessionWait; now: number }) {
  const left = timeLeft(wait, now);
  if (left !== null) return <span className={styles.left}>{countdownText(left)}</span>;
  return <span className={styles.reason}>{readOnlyReason(wait, now)}</span>;
}

// sessions-live FR-73: the wait whole — each question with its options and their descriptions, or the permission's tool,
// readable line and description — a subagent's tagged; then its time left or why it is read-only.
export function WaitView({ wait, now }: { wait: SessionWait; now: number }) {
  return (
    <span className={styles.wait}>
      {wait.agentId !== null && (
        <span>
          <Tag size="sm">{t("sessions.wait.subagent")}</Tag>
        </span>
      )}
      {(wait.questions ?? []).map((q) => (
        <span key={q.question} className={styles.question}>
          <QuestionHead question={q} />
          <span className={styles.options}>
            {q.options.map((o) => (
              <span key={o.label} className={styles.option}>
                <span>{o.label}</span>
                {o.description && <span className={styles.muted}>{o.description}</span>}
              </span>
            ))}
          </span>
          {q.multiSelect && <span className={styles.muted}>{t("sessions.wait.multi")}</span>}
        </span>
      ))}
      {wait.kind === "permission" && (
        <span className={styles.question}>
          {wait.toolName && <b>{wait.toolName}</b>}
          {wait.summary && <span className={styles.mono}>{wait.summary}</span>}
          {wait.description && <span className={styles.muted}>{wait.description}</span>}
        </span>
      )}
      <WaitStatus wait={wait} now={now} />
    </span>
  );
}
