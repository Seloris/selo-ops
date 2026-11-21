import { useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import { canSendReply, REPLY_MAX } from "./reply.ts";
import styles from "./ReplyForm.module.css";

// sessions-live FR-71, FR-72: « Répondre » at the end of « Ce qui est attendu »: the usual replies, each sent as its
// label, then a text of the person's own; every control waits while a reply is sent, a sent one clears the text.
export function ReplyForm({
  options,
  isPending,
  reason,
  error,
  onSend,
  initialText = "",
}: {
  options: readonly string[];
  isPending: boolean;
  // sessions-live FR-127: why the session takes no reply now; its buttons and « Envoyer » wait, the text stays.
  reason: string | null;
  // Why the last reply was refused or failed, in the page's words; the text stays.
  error: string | null;
  // `onSent`: called once the reply is sent, to clear the text.
  onSend: (prompt: string, onSent: () => void) => void;
  // sessions-live FR-125: the text « Reprendre » opens it with, focused.
  initialText?: string;
}) {
  const [text, setText] = useState(initialText);
  const isSendable = canSendReply(text) && !isPending && reason === null;
  const send = () => {
    if (isSendable) onSend(text.trim(), () => setText(""));
  };
  return (
    <div className={styles.reply}>
      <b className={styles.title}>{t("sessions.reply.title")}</b>
      <div className={styles.options} role="group" aria-label={t("sessions.reply.options")}>
        {options.map((label) => (
          <Button key={label} size="sm" disabled={isPending || reason !== null} onClick={() => onSend(label, () => undefined)}>
            {label}
          </Button>
        ))}
      </div>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <Field label={t("sessions.reply.label")} error={error}>
          {(control) => (
            <TextArea
              {...control}
              rows={3}
              value={text}
              autoFocus={initialText !== ""}
              maxLength={REPLY_MAX}
              disabled={isPending}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  send();
                }
              }}
            />
          )}
        </Field>
        {reason !== null && <p className={styles.reason}>{reason}</p>}
        <div className={styles.foot}>
          <span className={styles.count}>{t("sessions.reply.count", { count: text.length, max: REPLY_MAX })}</span>
          <Button type="submit" size="sm" variant="primary" disabled={!isSendable} title={t("sessions.reply.shortcut")}>
            {isPending ? t("sessions.reply.sending") : t("sessions.reply.send")}
          </Button>
        </div>
      </form>
    </div>
  );
}
