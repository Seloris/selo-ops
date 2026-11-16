import { useState, type KeyboardEvent } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Checkbox } from "../../../shared/ui/Checkbox.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import type { SessionWait } from "../data/sessionView.ts";
import type { WaitAnswerBody } from "../data/useAnswerWaitMutation.ts";
import { QuestionHead, WaitStatus, WaitView } from "./WaitView.tsx";
import { REPLY_MAX as ANSWER_MAX } from "./reply.ts";
import { answersOf, isAnswerComplete, isOneTap, permissionAnswerOf, type AnswerDraft } from "./waits.ts";
import styles from "./WaitAnswerForm.module.css";

type Question = NonNullable<SessionWait["questions"]>[number];

// sessions-live FR-75: the answer to a wait « en attente », in the detail. A single question with one choice sends the
// option tapped, or its text; several questions or a multi-select send with « Envoyer » once each has an option or a
// text; a permission is allowed, or denied with an optional message. While sent, every control waits and the button
// pressed reads « Envoi… »; a failure shows its reason above the buttons, the answer kept. Every wait may instead be
// released to Claude Code's dialog, with no confirmation.
export function WaitAnswerForm({
  wait,
  now,
  isPending,
  isDisabled,
  error,
  onSend,
}: {
  wait: SessionWait;
  now: number;
  // This wait's answer is under way.
  isPending: boolean;
  // Another answer of the page is under way: one at a time.
  isDisabled: boolean;
  error: string | null;
  onSend: (body: WaitAnswerBody) => void;
}) {
  const [draft, setDraft] = useState<AnswerDraft>({});
  const [message, setMessage] = useState("");
  const [pressed, setPressed] = useState<string | null>(null);
  const questions = wait.questions ?? [];
  const isLocked = isPending || isDisabled;
  const sending = (key: string, label: string) => (isPending && pressed === key ? t("sessions.wait.sending") : label);
  const send = (key: string, body: WaitAnswerBody) => {
    setPressed(key);
    onSend(body);
  };
  const release = (
    <Button size="sm" variant="quiet" disabled={isLocked} onClick={() => send("release", { release: true })}>
      {sending("release", t("sessions.wait.release"))}
    </Button>
  );
  const edit = (q: Question, change: Partial<AnswerDraft[string]>) =>
    setDraft((d) => ({ ...d, [q.question]: { picked: d[q.question]?.picked ?? [], text: d[q.question]?.text ?? "", ...change } }));

  if (wait.kind === "permission") {
    return (
      <div className={styles.answer}>
        <WaitView wait={wait} now={now} />
        <Field label={t("sessions.wait.message")} error={null}>
          {(control) => <TextArea {...control} rows={2} value={message} maxLength={ANSWER_MAX} disabled={isLocked} onChange={(event) => setMessage(event.target.value)} />}
        </Field>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <div className={styles.foot}>
          {release}
          <Button size="sm" disabled={isLocked} onClick={() => send("deny", permissionAnswerOf("deny", message))}>
            {sending("deny", t("sessions.wait.deny"))}
          </Button>
          <Button size="sm" variant="primary" disabled={isLocked} onClick={() => send("allow", permissionAnswerOf("allow", message))}>
            {sending("allow", t("sessions.wait.allow"))}
          </Button>
        </div>
      </div>
    );
  }

  const isTap = isOneTap(questions);
  const canSend = !isLocked && isAnswerComplete(questions, draft);
  const submit = () => {
    if (canSend) send("send", { answers: answersOf(questions, draft) });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      submit();
    }
  };
  return (
    <form
      className={styles.answer}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {wait.agentId !== null && (
        <span>
          <Tag size="sm">{t("sessions.wait.subagent")}</Tag>
        </span>
      )}
      {questions.map((q) => {
        const picked = draft[q.question]?.picked ?? [];
        const text = draft[q.question]?.text ?? "";
        return (
          <fieldset key={q.question} className={styles.question} disabled={isLocked}>
            <legend className={styles.legend}>
              <QuestionHead question={q} />
            </legend>
            <div className={styles.options}>
              {q.options.map((o) =>
                q.multiSelect ? (
                  <label key={o.label} className={styles.check}>
                    <Checkbox
                      checked={picked.includes(o.label)}
                      onChange={(event) => edit(q, { picked: event.target.checked ? [...picked, o.label] : picked.filter((l) => l !== o.label) })}
                    />
                    <span className={styles.option}>
                      <span>{o.label}</span>
                      {o.description && <span className={styles.muted}>{o.description}</span>}
                    </span>
                  </label>
                ) : (
                  <button
                    key={o.label}
                    type="button"
                    className={`${styles.choice} ${picked.includes(o.label) ? styles.picked : ""}`}
                    aria-pressed={isTap ? undefined : picked.includes(o.label)}
                    onClick={() => (isTap ? send(`option:${o.label}`, { answers: { [q.question]: o.label } }) : edit(q, { picked: [o.label] }))}
                  >
                    <span className={styles.option}>
                      <b>{sending(`option:${o.label}`, o.label)}</b>
                      {o.description && <span className={styles.muted}>{o.description}</span>}
                    </span>
                  </button>
                ),
              )}
            </div>
            {q.multiSelect && <span className={styles.muted}>{t("sessions.wait.multi")}</span>}
            <Field label={t("sessions.wait.other")} error={null}>
              {(control) => <TextArea {...control} rows={2} value={text} maxLength={ANSWER_MAX} onChange={(event) => edit(q, { text: event.target.value })} onKeyDown={onKeyDown} />}
            </Field>
            <span className={styles.count}>{t("sessions.reply.count", { count: text.length, max: ANSWER_MAX })}</span>
          </fieldset>
        );
      })}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.foot}>
        <WaitStatus wait={wait} now={now} />
        {release}
        <Button type="submit" size="sm" variant="primary" disabled={!canSend} title={t("sessions.wait.shortcut")}>
          {sending("send", t("sessions.wait.send"))}
        </Button>
      </div>
    </form>
  );
}
