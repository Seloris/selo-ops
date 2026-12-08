import { useState, type CSSProperties } from "react";
import { t, tn, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Checkbox } from "../../../shared/ui/Checkbox.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { Modal } from "../../../shared/ui/Modal.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import { MessageMarkdown } from "../../sessions/ui/MessageMarkdown.tsx";
import { isGenerationValid, pickedCount, verdictColor, verdictLabel, type GenLine } from "./qaView.ts";
import { TITLE_MAX } from "./TicketForm.tsx";
import { TYPE_COLOR, TYPE_ICON, typeLabel } from "./TicketParts.tsx";
import styles from "./QaTicketsDialog.module.css";
import ticketStyles from "./Tickets.module.css";

const TYPES = ["bug", "dev"] as const;

// `workbench` FR-61: « Générer les tickets », one line per « KO » or « Bloqué » check, its box, its type, its title and its
// fiche folded; a check already a ticket, or handed, shown taken, its box disabled.
export function QaTicketsDialog({
  initial,
  isPending,
  error,
  onCreate,
  onClose,
}: {
  initial: GenLine[];
  isPending: boolean;
  error: string | null;
  onCreate(lines: GenLine[]): void;
  onClose(): void;
}) {
  const [lines, setLines] = useState(initial);
  const edit = (key: string, change: Partial<GenLine>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...change } : l)));
  const checkAll = (isChecked: boolean) => setLines((all) => all.map((l) => (l.taken === null ? { ...l, isChecked } : l)));
  const count = pickedCount(lines);
  return (
    <Modal
      title={t("workbench.qa.gen.title")}
      closeLabel={t("workbench.qa.gen.close")}
      onClose={() => !isPending && onClose()}
      footer={
        lines.length > 0 && (
          <Button variant="primary" disabled={isPending || !isGenerationValid(lines)} onClick={() => onCreate(lines)}>
            {tn("workbench.qa.gen.create", count)}
          </Button>
        )
      }
    >
      {lines.length === 0 ? (
        <EmptyState>{t("workbench.qa.gen.empty")}</EmptyState>
      ) : (
        <>
          <p>{t("workbench.qa.gen.intro")}</p>
          <div className={styles.bulk}>
            <Button size="sm" variant="quiet" disabled={isPending} onClick={() => checkAll(true)}>
              {t("workbench.qa.gen.checkAll")}
            </Button>
            <Button size="sm" variant="quiet" disabled={isPending} onClick={() => checkAll(false)}>
              {t("workbench.qa.gen.uncheckAll")}
            </Button>
          </div>
          <ul className={styles.list}>
            {lines.map((line) => (
              <li key={line.key} className={styles.line} style={{ "--t": TYPE_COLOR[line.type] } as CSSProperties}>
                <div className={styles.head}>
                  <Checkbox aria-label={t("workbench.qa.gen.pick", { title: line.title })} checked={line.isChecked} disabled={line.taken !== null || isPending} onChange={(e) => edit(line.key, { isChecked: e.target.checked })} />
                  <Tag size="sm" color={verdictColor(line.verdict)}>
                    {verdictLabel(line.verdict)}
                  </Tag>
                  <div className={ticketStyles.typeChips} role="group" aria-label={t("workbench.ticket.typeLabel")}>
                    {TYPES.map((type) => (
                      <button key={type} type="button" className={ticketStyles.typeChoice} style={{ "--t": TYPE_COLOR[type] } as CSSProperties} aria-pressed={line.type === type} disabled={line.taken !== null || isPending} onClick={() => edit(line.key, { type })}>
                        {TYPE_ICON[type]}
                        {typeLabel(type)}
                      </button>
                    ))}
                  </div>
                  {line.taken !== null && <span className={styles.taken}>{line.taken.kind === "ticket" ? t("workbench.qa.gen.taken", { id: line.taken.id }) : t("workbench.qa.gen.handed", { date: line.taken.date })}</span>}
                </div>
                <TextInput aria-label={t("workbench.qa.gen.titleLabel")} value={line.title} maxLength={TITLE_MAX} disabled={line.taken !== null || isPending} onChange={(e) => edit(line.key, { title: e.target.value })} />
                <details className={styles.fiche}>
                  <summary>{t("workbench.qa.gen.fiche")}</summary>
                  {Object.entries(line.fields[line.type]).map(([key, text]) =>
                    text?.trim() ? (
                      <div key={key}>
                        <h4 className={styles.label}>{t(`workbench.ticket.field.${key}` as MessageKey)}</h4>
                        <MessageMarkdown text={text} />
                      </div>
                    ) : null,
                  )}
                </details>
              </li>
            ))}
          </ul>
        </>
      )}
      {error !== null && <ErrorMessage>{t("workbench.qa.gen.failed", { reason: error })}</ErrorMessage>}
    </Modal>
  );
}
