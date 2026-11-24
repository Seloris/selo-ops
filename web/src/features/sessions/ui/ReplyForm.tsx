import { useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import { AttachButton, AttachmentDrop } from "./Attachments.tsx";
import { canSendReply, REPLY_MAX } from "./reply.ts";
import { useAttachments, type UploadAttachment } from "./useAttachments.ts";
import styles from "./ReplyForm.module.css";

// sessions-live FR-71, FR-72: « Répondre » at the end of « Ce qui est attendu »: the usual replies, each sent as its
// label, then a text of the person's own with its attached files (FR-133); every control waits while a reply is sent, a
// sent one clears the text and the files.
export function ReplyForm({
  options,
  isPending,
  reason,
  isQueue,
  error,
  onSend,
  onUpload,
}: {
  options: readonly string[];
  isPending: boolean;
  // sessions-live FR-127: why the session takes no reply now; its buttons and « Envoyer » wait, the text stays.
  reason: string | null;
  // sessions-live FR-151: the session works in the background: « Envoyer » queues the text, the usual replies wait.
  isQueue: boolean;
  // Why the last reply was refused or failed, in the page's words; the text stays.
  error: string | null;
  // `attachments`: the ids of the files stored; `onSent`: called once the reply is sent, to clear the text and the files.
  onSend: (prompt: string, attachments: string[], onSent: () => void) => void;
  onUpload: UploadAttachment;
}) {
  const [text, setText] = useState("");
  const attachments = useAttachments(onUpload);
  const isSendable = canSendReply(text) && !isPending && reason === null && !attachments.isStoring;
  const send = () => {
    if (isSendable)
      onSend(text.trim(), attachments.ids, () => {
        setText("");
        attachments.clear();
      });
  };
  return (
    <div className={styles.reply}>
      <b className={styles.title}>{t("sessions.reply.title")}</b>
      <div className={styles.options} role="group" aria-label={t("sessions.reply.options")}>
        {options.map((label) => (
          <Button key={label} size="sm" disabled={isPending || reason !== null || isQueue} onClick={() => onSend(label, [], () => undefined)}>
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
        <AttachmentDrop attachments={attachments}>
          <Field label={t("sessions.reply.label")} error={error}>
            {(control) => (
              <TextArea
                {...control}
                rows={3}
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
            )}
          </Field>
        </AttachmentDrop>
        {reason !== null && <p className={styles.reason}>{reason}</p>}
        {isQueue && <p className={styles.reason}>{t("sessions.reply.queueHint")}</p>}
        <div className={styles.foot}>
          <span className={styles.count}>{t("sessions.reply.count", { count: text.length, max: REPLY_MAX })}</span>
          <AttachButton attachments={attachments} disabled={isPending} />
          <Button type="submit" size="sm" variant="primary" disabled={!isSendable} title={t("sessions.reply.shortcut")}>
            {isPending ? t("sessions.reply.sending") : isQueue ? t("sessions.reply.queue") : t("sessions.reply.send")}
          </Button>
        </div>
      </form>
    </div>
  );
}
