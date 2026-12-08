import type { CSSProperties } from "react";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { SparkIcon } from "../../../shared/ui/icons.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import { FIELDS_OF, MULTILINE, TICKET_TYPES, type TicketFields, type TicketType } from "./board.ts";
import { TYPE_COLOR, TYPE_ICON, typeLabel } from "./TicketParts.tsx";
import styles from "./Tickets.module.css";

export interface TicketDraft {
  type: TicketType | null;
  title: string;
  fields: TicketFields;
  // `ticket` BR-21: « Échéance », `YYYY-MM-DD`, empty or absent for none.
  dueDate?: string;
}
export const TITLE_MAX = 200;
const MAX: Record<keyof TicketFields, number> = { description: 4000, text: 4000, scope: 100, steps: 4000, expected: 2000, observed: 2000, where: 200, evidence: 8000 };
// FR-46: « Créer » waits for a type and a title.
export const isDraftValid = (d: TicketDraft) => d.type !== null && d.title.trim() !== "" && d.title.trim().length <= TITLE_MAX;
// Only the fields of its type are sent, emptied ones left out.
export const fieldsOf = (d: TicketDraft): TicketFields =>
  Object.fromEntries((d.type === null ? [] : FIELDS_OF[d.type]).flatMap((k) => (d.fields[k]?.trim() ? [[k, d.fields[k].trim()]] : [])));
// FR-47: the title and fields still as Claude proposed them, marked « proposé ».
export const proposedKeys = (s: { title: string; fields: TicketFields }, d: TicketDraft): ReadonlySet<string> =>
  new Set(["title", ...Object.keys(s.fields)].filter((k) => (k === "title" ? d.title === s.title : d.fields[k as keyof TicketFields] === s.fields[k as keyof TicketFields])));
// BR-21: a due date sent on create only when set.
export const dueDateOf = (d: TicketDraft): { dueDate?: string } => (d.dueDate ? { dueDate: d.dueDate } : {});
// An edit sends every field of its type, an emptied one as "" so that the API clears it (it merges the others).
export const editedFieldsOf = (d: TicketDraft): TicketFields => Object.fromEntries((d.type === null ? [] : FIELDS_OF[d.type]).map((k) => [k, d.fields[k]?.trim() ?? ""]));

// `workbench` FR-46, FR-47: the type chips, the title and the fiche of the type chosen; in Auto, the type suggested and
// each field Claude proposed marked « proposé », all of them open to change.
export function TicketForm({
  draft,
  onChange,
  suggested,
  disabled = false,
  isTypeShown = true,
}: {
  draft: TicketDraft;
  onChange(draft: TicketDraft): void;
  suggested: { type: TicketType; reason: string; keys: ReadonlySet<string> } | null;
  disabled?: boolean;
  // FR-37: the « Nouveau ticket » entry shows the type in its own chips.
  isTypeShown?: boolean;
}) {
  const proposed = (key: string) =>
    suggested?.keys.has(key) ? (
      <span className={styles.proposed}>
        <SparkIcon />
        {t("workbench.ticket.proposed")}
      </span>
    ) : null;
  const field = (key: keyof TicketFields) => {
    const label = t(`workbench.ticket.field.${key}` as MessageKey);
    const props = {
      "aria-label": label,
      value: draft.fields[key] ?? "",
      maxLength: MAX[key],
      disabled,
      placeholder: t(`workbench.ticket.placeholder.${key}` as MessageKey),
      onChange: (event: { target: { value: string } }) => onChange({ ...draft, fields: { ...draft.fields, [key]: event.target.value } }),
    };
    return (
      <label key={key} className={styles.formField}>
        <span className={styles.label}>
          {label}
          {proposed(key)}
          {(key === "where" || key === "evidence" || key === "scope") && <span className={styles.optional}>{t("workbench.ticket.optional")}</span>}
        </span>
        {MULTILINE.has(key) ? <TextArea rows={key === "steps" || key === "description" || key === "text" ? 4 : 2} {...props} /> : <TextInput {...props} />}
      </label>
    );
  };
  return (
    <div className={styles.form}>
      {isTypeShown && (
        <div className={styles.formField}>
          <span className={styles.label}>{t("workbench.ticket.typeLabel")}</span>
          <div className={styles.typeChips} role="group" aria-label={t("workbench.ticket.typeLabel")}>
            {TICKET_TYPES.map((type) => (
              <button key={type} type="button" className={styles.typeChoice} style={{ "--t": TYPE_COLOR[type] } as CSSProperties} aria-pressed={draft.type === type} disabled={disabled} onClick={() => onChange({ ...draft, type })}>
                {TYPE_ICON[type]}
                {typeLabel(type)}
                {suggested?.type === type && (
                  <span className={styles.suggested}>
                    <SparkIcon />
                    {t("workbench.ticket.suggested")}
                  </span>
                )}
              </button>
            ))}
          </div>
          {suggested !== null && suggested.reason !== "" && <span className={styles.reason}>{t("workbench.ticket.reason", { reason: suggested.reason })}</span>}
        </div>
      )}
      {draft.type !== null && (
        <>
          <label className={styles.formField}>
            <span className={styles.label}>
              {t("workbench.ticket.field.title")}
              {proposed("title")}
            </span>
            <TextInput
              aria-label={t("workbench.ticket.field.title")}
              value={draft.title}
              maxLength={TITLE_MAX}
              disabled={disabled}
              placeholder={t(`workbench.ticket.placeholder.title.${draft.type}` as MessageKey)}
              onChange={(event) => onChange({ ...draft, title: event.target.value.replace(/[\r\n]+/g, " ") })}
            />
          </label>
          {FIELDS_OF[draft.type].map(field)}
          <label className={styles.formField}>
            <span className={styles.label}>
              {t("workbench.ticket.field.dueDate")}
              <span className={styles.optional}>{t("workbench.ticket.optional")}</span>
            </span>
            <TextInput type="date" aria-label={t("workbench.ticket.field.dueDate")} value={draft.dueDate ?? ""} disabled={disabled} onChange={(event) => onChange({ ...draft, dueDate: event.target.value })} />
          </label>
        </>
      )}
    </div>
  );
}
