import { useId, useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import { AttachButton, AttachmentDrop } from "./Attachments.tsx";
import { canSendReply, isNearLimit, REPLY_MAX } from "./reply.ts";
import { useAttachments, type UploadAttachment } from "./useAttachments.ts";
import styles from "./ReplyForm.module.css";

// sessions-live FR-71, FR-72: « Répondre » at the dock's end, on one line: the usual replies, each sent as its label, then a
// text of the person's own, its field growing with it, with its attached files (FR-133); every control waits while a
// reply is sent, a sent one clears the text and the files.
export function ReplyForm({
  options,
  isPending,
  reason,
  isQueue,
  isAnswer = false,
  error,
  onSend,
  onUse,
  onIdle,
  onUpload,
}: {
  options: readonly string[];
  isPending: boolean;
  // sessions-live FR-127: why the session takes no reply now; its buttons and « Envoyer » wait, the text stays.
  reason: string | null;
  // sessions-live FR-151: the session works in the background: « Envoyer » queues the text, the usual replies wait.
  isQueue: boolean;
  // sessions-live FR-177: « Envoyer » answers the question set the session waits on: the usual replies wait, no file goes.
  isAnswer?: boolean;
  // Why the last reply was refused or failed, in the page's words; the text stays.
  error: string | null;
  // `attachments`: the ids of the files stored; `onSent`: called once the reply is sent, to clear the text and the files.
  onSend: (prompt: string, attachments: string[], onSent: () => void) => void;
  // FR-19: the person is in the form; `onIdle`: its text was sent, or they left it with nothing typed nor attached.
  onUse: () => void;
  onIdle: (isSent: boolean) => void;
  onUpload: UploadAttachment;
}) {
  const [text, setText] = useState("");
  const errorId = useId();
  const attachments = useAttachments(onUpload);
  const isAttachRefused = isAnswer && attachments.files.length > 0;
  const isSendable = canSendReply(text) && !isPending && reason === null && !attachments.isStoring && !isAttachRefused;
  const send = () => {
    if (isSendable)
      onSend(text.trim(), attachments.ids, () => {
        setText("");
        attachments.clear();
        onIdle(true);
      });
  };
  return (
    <form
      className={styles.reply}
      aria-label={t("sessions.reply.title")}
      onFocus={onUse}
      onChange={onUse}
      onDrop={onUse}
      onBlur={(event) => {
        // The window losing the focus (the file picker, Alt+Tab) keeps the active element in the form.
        const isLeft = !event.currentTarget.contains(event.relatedTarget) && !event.currentTarget.contains(document.activeElement);
        if (isLeft && text === "" && attachments.files.length === 0) onIdle(false);
      }}
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
      {reason !== null && <p className={styles.reason}>{reason}</p>}
      {isAttachRefused && (
        <p className={styles.error} role="alert">
          {t("sessions.reply.answerNoFiles")}
        </p>
      )}
      {/* FR-133: the whole line is the drop target, the attached files in a row under it. */}
      <AttachmentDrop attachments={attachments}>
        <div className={styles.line}>
          <div className={styles.options} role="group" aria-label={t("sessions.reply.options")}>
            {options.map((label) => (
              <Button key={label} size="sm" disabled={isPending || reason !== null || isQueue || isAnswer} onClick={() => onSend(label, [], () => undefined)}>
                {label}
              </Button>
            ))}
          </div>
          <div className={styles.field}>
            <TextArea
              isGrowing
              rows={1}
              // FR-19: what the dock's height never takes, one line.
              data-give={40}
              aria-label={t("sessions.reply.label")}
              aria-invalid={error !== null}
              aria-describedby={error ? errorId : undefined}
              placeholder={t("sessions.reply.label")}
              value={text}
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
          </div>
          {isNearLimit(text) && <span className={styles.count}>{t("sessions.reply.count", { count: text.length, max: REPLY_MAX })}</span>}
          <AttachButton attachments={attachments} disabled={isPending} />
          <Button type="submit" size="sm" variant="primary" disabled={!isSendable} title={t("sessions.reply.shortcut")}>
            {isPending ? t("sessions.reply.sending") : isQueue ? t("sessions.reply.queue") : t("sessions.reply.send")}
          </Button>
        </div>
      </AttachmentDrop>
      {isQueue && <p className={styles.reason}>{t("sessions.reply.queueHint")}</p>}
      {isAnswer && <p className={styles.reason}>{t("sessions.reply.answerHint")}</p>}
    </form>
  );
}
