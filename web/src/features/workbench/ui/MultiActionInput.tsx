import { useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import { actionOf, chosenAfter, maxOf, MULTI_ACTIONS, type ActionState, type MultiAction } from "./multiAction.ts";
import styles from "./MultiActionInput.module.css";

// `project` BR-09, `sessions-live` FR-115, `workbench` FR-24: the six actions above one text; « Dev maintenant » with the
// usual replies (sessions-live FR-71); a success clears the text, a reply (« Dev maintenant », « Libre ») keeps its choice, the rest go back to the opening one, a refusal
// keeps both with its reason above « Envoyer ».
export function MultiActionInput({
  states,
  replyOptions,
  isPending,
  error,
  onSend,
}: {
  states: Record<MultiAction, ActionState>;
  // The usual replies, shown while « Dev maintenant » is chosen.
  replyOptions: readonly string[];
  isPending: boolean;
  // The last refusal, in the page's words, shown while its action is chosen.
  error: { action: MultiAction; text: string } | null;
  // `onSent`: called once the action succeeded.
  onSend: (action: MultiAction, text: string, onSent: () => void) => void;
}) {
  // null: the opening choice, which follows the dev agent once the sessions are read.
  const [chosen, setChosen] = useState<MultiAction | null>(null);
  const [text, setText] = useState("");
  const action = actionOf(chosen, states);
  const reason = states[action].reason;
  const max = maxOf(action);
  const isSendable = text.trim() !== "" && text.length <= max && reason === null && !isPending;
  const send = () => {
    if (!isSendable) return;
    onSend(action, text.trim(), () => {
      setText("");
      setChosen(chosenAfter(action));
    });
  };
  return (
    <div className={styles.multi}>
      <div className={styles.choice}>
        <Segmented
          label={t("workbench.multi.choice")}
          options={MULTI_ACTIONS.map((a) => ({ value: a, label: t(`workbench.multi.${a}`), disabled: states[a].isOff, title: states[a].isOff ? (states[a].reason ?? undefined) : undefined }))}
          value={action}
          onChange={setChosen}
        />
      </div>
      {action === "dev" && replyOptions.length > 0 && (
        <div className={styles.options} role="group" aria-label={t("sessions.reply.options")}>
          {replyOptions.map((label) => (
            <Button key={label} size="sm" disabled={isPending || reason !== null} onClick={() => onSend("dev", label, () => undefined)}>
              {label}
            </Button>
          ))}
        </div>
      )}
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <Field label={t("workbench.multi.label")} error={error?.action === action ? error.text : null}>
          {(control) => (
            <TextArea
              {...control}
              rows={3}
              value={text}
              maxLength={max}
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
        <div className={styles.foot}>
          {reason !== null && <span className={styles.reason}>{reason}</span>}
          <span className={styles.count}>{t("sessions.reply.count", { count: text.length, max })}</span>
          <Button type="submit" size="sm" variant="primary" disabled={!isSendable} title={reason ?? t("sessions.reply.shortcut")}>
            {isPending ? t("sessions.reply.sending") : t("sessions.reply.send")}
          </Button>
        </div>
      </form>
    </div>
  );
}
