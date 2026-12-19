import { useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import type { TicketStatus } from "./board.ts";
import { columnLabel } from "./TicketBoard.tsx";
import styles from "./Tickets.module.css";
import { CORRECTION_MAX, type MoveOption, type MovePlan } from "./ticketMove.ts";

export type MoveQuestion = { ticketId: number; target: TicketStatus; plan: Extract<MovePlan, { kind: "ask" }> };

const optionLabel = (option: MoveOption, question: MoveQuestion) => {
  if (option === "stop") return question.target === "archived" ? t("workbench.move.option.stopArchive") : t("workbench.move.option.stop", { column: columnLabel(question.target) });
  if (option === "deliver") return question.plan.reason === "attached" ? t("workbench.move.option.stopDeliver") : t("workbench.move.option.deliver");
  return t(`workbench.move.option.${option}`);
};

// `workbench` FR-44, FR-48, `ticket` BR-29: « Déplacer #{n} vers « {colonne} » ? », what happens to its session or why
// the move cannot be done, the hint that a move acts on the session, its options (the first primary, last in the row) and « Annuler »; the card stays in its column
// until one is clicked, a refusal of the api shown in it. `session` BR-92: from « Review » to « Construction », the
// correction's text first, « Envoyer la correction » disabled while it is empty.
export function MoveDialog({ question, isPending, error, onChoose, onCancel }: { question: MoveQuestion | null; isPending: boolean; error: string | null; onChoose(option: MoveOption, text?: string): void; onCancel(): void }) {
  const options = question?.plan.options ?? [];
  const isCorrection = question?.plan.reason === "correct";
  const [text, setText] = useState("");
  // A new question starts with an empty text.
  const [asked, setAsked] = useState(question);
  if (asked !== question) {
    setAsked(question);
    setText("");
  }
  return (
    <ConfirmDialog
      isOpen={question !== null}
      title={question === null ? "" : t("workbench.move.title", { id: question.ticketId, column: columnLabel(question.target) })}
      message={question === null ? "" : t(`workbench.move.reason.${question.plan.reason}`)}
      cancelLabel={t("workbench.move.cancel")}
      isPending={isPending}
      error={error}
      onCancel={onCancel}
      choices={
        question !== null &&
        [...options].reverse().map((option) => (
          <Button
            key={option}
            variant={option === options[0] ? "primary" : "quiet"}
            disabled={isPending || (option === "correct" && text.trim() === "")}
            onClick={() => onChoose(option, option === "correct" ? text.trim() : undefined)}
          >
            {optionLabel(option, question)}
          </Button>
        ))
      }
    >
      {isCorrection && (
        <TextArea
          aria-label={t("workbench.move.correction.label")}
          placeholder={t("workbench.move.correction.placeholder")}
          rows={4}
          maxLength={CORRECTION_MAX}
          disabled={isPending}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      )}
      <p className={styles.muted}>{t("workbench.move.hint")}</p>
    </ConfirmDialog>
  );
}
