import { useContext, useEffect, useEffectEvent, useId, useMemo, useRef, useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { StopIcon } from "../../../shared/ui/icons.tsx";
import { PillField, type PillFieldHandle, type PillLists } from "../../../shared/ui/PillField.tsx";
import { AttachButton, AttachmentDrop } from "./Attachments.tsx";
import { canSendReply, isNearLimit, REPLY_MAX } from "./reply.ts";
import { fullIdsIn, refRanges } from "./sessionRefs.ts";
import { FieldRef, isKnownRef, SessionRefsContext } from "./SessionRefText.tsx";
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
  sendNow = null,
  isSendingNow = false,
  interrupt = null,
  error,
  onSend,
  onUse,
  onIdle,
  onUpload,
  onDraftIds,
  refLists,
}: {
  options: readonly string[];
  isPending: boolean;
  // sessions-live FR-127: why the session takes no reply now; its buttons and « Envoyer » wait, the text stays.
  reason: string | null;
  // sessions-live FR-151: the session works in the background: « Envoyer » queues the text, the usual replies wait.
  isQueue: boolean;
  // sessions-live FR-177: « Envoyer » answers the question set the session waits on: the usual replies wait, no file goes.
  isAnswer?: boolean;
  // sessions-live FR-151: « Envoyer maintenant », the text sent at once, the turn in progress interrupted; null when not offered.
  sendNow?: { isPending: boolean; onSend: (prompt: string, attachments: string[], onSent: () => void) => void } | null;
  // An « Envoyer maintenant » is under way, this one or a queued message's: only the button clicked reads « Envoi… ».
  isSendingNow?: boolean;
  // sessions-live FR-236: « Interrompre le tour », the session left waiting for the next message; null when not offered.
  interrupt?: { isPending: boolean; onInterrupt: () => void } | null;
  // Why the last reply was refused or failed, in the page's words; the text stays.
  error: string | null;
  // `attachments`: the ids of the files stored; `onSent`: called once the reply is sent, to clear the text and the files.
  onSend: (prompt: string, attachments: string[], onSent: () => void) => void;
  // FR-19: the person is in the form; `onIdle`: its text was sent, or they left it with nothing typed nor attached.
  onUse: () => void;
  onIdle: (isSent: boolean) => void;
  onUpload: UploadAttachment;
  // sessions-live FR-250: the sessions' full ids the text holds, so that the page looks up those its list does not hold.
  onDraftIds: (ids: string[]) => void;
  // sessions-live FR-251, FR-252: the lists « @ » and « # » open.
  refLists: PillLists;
}) {
  const [text, setText] = useState("");
  const field = useRef<PillFieldHandle>(null);
  const refs = useContext(SessionRefsContext);
  const recognise = useMemo(() => (value: string) => (refs === null ? [] : refRanges(value, (piece) => isKnownRef(refs, piece))), [refs]);
  const draftIds = fullIdsIn(text).join(" ");
  const tellDraftIds = useEffectEvent(onDraftIds);
  useEffect(() => tellDraftIds(draftIds === "" ? [] : draftIds.split(" ")), [draftIds]);
  const errorId = useId();
  const attachments = useAttachments(onUpload);
  const isAttachRefused = isAnswer && attachments.files.length > 0;
  // FR-236: while the turn is being cut, nothing goes nor is queued; the text stays editable.
  const isSendable = canSendReply(text) && !isPending && !interrupt?.isPending && reason === null && !attachments.isStoring && !isAttachRefused;
  const send = (onSendText = onSend) => {
    if (isSendable)
      onSendText(text.trim(), attachments.ids, () => {
        field.current?.clear();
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
            <PillField
              ref={field}
              // FR-19: what the dock's height never takes, one line.
              data-give={40}
              label={t("sessions.reply.label")}
              isInvalid={error !== null}
              describedBy={error ? errorId : undefined}
              maxLength={REPLY_MAX}
              disabled={isPending}
              recognise={recognise}
              drawPill={(value) => <FieldRef text={value} />}
              lists={refLists}
              listHint={t("sessions.reply.pick.hint")}
              onChange={(value) => {
                setText(value);
                onUse();
              }}
              onSubmit={() => send()}
            />
          </div>
          {isNearLimit(text) && <span className={styles.count}>{t("sessions.reply.count", { count: text.length, max: REPLY_MAX })}</span>}
          <div className={styles.tools}>
            <AttachButton attachments={attachments} disabled={isPending} />
            {interrupt && (
              <IconButton label={t("sessions.reply.interrupt")} disabled={isPending || interrupt.isPending} onClick={interrupt.onInterrupt}>
                <StopIcon />
              </IconButton>
            )}
          </div>
          <div className={styles.actions}>
            {sendNow && (
              <Button size="sm" disabled={!isSendable} title={t("sessions.reply.sendNowTitle")} onClick={() => send(sendNow.onSend)}>
                {sendNow.isPending ? t("sessions.reply.sending") : t("sessions.queue.sendNow")}
              </Button>
            )}
            <Button type="submit" size="sm" variant="primary" disabled={!isSendable} title={t("sessions.reply.shortcut")}>
              {isPending && !isSendingNow ? t("sessions.reply.sending") : isQueue ? t("sessions.reply.queue") : t("sessions.reply.send")}
            </Button>
          </div>
        </div>
      </AttachmentDrop>
      {isQueue && <p className={styles.reason}>{t("sessions.reply.queueHint")}</p>}
      {isAnswer && <p className={styles.reason}>{t("sessions.reply.answerHint")}</p>}
    </form>
  );
}
