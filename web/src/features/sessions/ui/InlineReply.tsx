import { useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { ChatIcon } from "../../../shared/ui/icons.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import type { Session } from "../data/sessionView.ts";
import { canSendReply, REPLY_MAX, replyBlockText } from "./reply.ts";
import styles from "./InlineReply.module.css";

// sessions-live FR-126: the « Répondre » field of a row, a card or a sub-session line, one unfolded on the page.
export interface InlineReply {
  // The field unfolded, by its place and session (a child shows both as a row and in its parent's « Sous-sessions »).
  openKey: string | null;
  // Unfolds that field, folding any other, or folds it when it is the one unfolded.
  onToggle: (key: string) => void;
  // The session whose reply is on its way, one at a time on the page.
  pendingId: string | null;
  // Why the session's last reply was refused or failed, in the page's words.
  errorOf: (id: string) => string | null;
  // `onSent`: called once the reply is sent; the field of `key` folds then, unless another one was unfolded meanwhile.
  onSend: (key: string, session: Session, prompt: string, onSent: () => void) => void;
}

// `work-{landing id}`: a landing's sub-row (FR-156), its work's session showing under each landing that took it.
export type ReplyPlace = "row" | "card" | "sub" | `work-${string}`;
export const replyKeyOf = (place: ReplyPlace, s: Session) => `${place}:${s.id}`;

// The icon button: greyed while the session takes no reply, its reason on hover and focus (FR-127); kept focusable,
// and still folding a field left open when the session turned greyed meanwhile.
export function InlineReplyButton({ session: s, place, reply }: { session: Session; place: ReplyPlace; reply: InlineReply }) {
  const reason = replyBlockText(s.replyBlock);
  const isOpen = reply.openKey === replyKeyOf(place, s);
  const isOff = reason !== null && !isOpen;
  return (
    <IconButton
      label={reason === null ? t("sessions.reply.inline") : t("sessions.reply.inlineOff", { reason })}
      tooltip={reason ?? undefined}
      aria-disabled={isOff || undefined}
      aria-expanded={isOff ? undefined : isOpen}
      onClick={() => {
        if (!isOff) reply.onToggle(replyKeyOf(place, s));
      }}
    >
      <ChatIcon />
    </IconButton>
  );
}

// The field unfolded under the row, card or line: one line, « Envoyer » or Ctrl+Entrée, Échap folds it.
export function InlineReplyField({ session: s, place, reply }: { session: Session; place: ReplyPlace; reply: InlineReply }) {
  const [text, setText] = useState("");
  if (reply.openKey !== replyKeyOf(place, s)) return null;
  const reason = replyBlockText(s.replyBlock);
  const isPending = reply.pendingId !== null;
  const isSendable = canSendReply(text) && !isPending && reason === null;
  const error = reply.errorOf(s.id);
  const send = () => {
    if (isSendable) reply.onSend(replyKeyOf(place, s), s, text.trim(), () => setText(""));
  };
  return (
    <form
      className={styles.field}
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <div className={styles.line}>
        <TextInput
          value={text}
          autoFocus
          maxLength={REPLY_MAX}
          placeholder={t("sessions.reply.label")}
          aria-label={t("sessions.reply.label")}
          aria-invalid={error !== null}
          disabled={isPending}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              reply.onToggle(replyKeyOf(place, s));
            } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              send();
            }
          }}
        />
        <Button type="submit" size="sm" variant="primary" disabled={!isSendable} title={t("sessions.reply.shortcut")}>
          {reply.pendingId === s.id ? t("sessions.reply.sending") : t("sessions.reply.send")}
        </Button>
      </div>
      {error !== null ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : (
        reason !== null && <p className={styles.reason}>{reason}</p>
      )}
    </form>
  );
}
