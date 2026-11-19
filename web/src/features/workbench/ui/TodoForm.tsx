import { useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import { todoCheck } from "./todoView.ts";
import styles from "./WorkbenchParts.module.css";

export interface TodoFields {
  title: string;
  description: string;
}

// `workbench` FR-20, FR-21: a to-do item's title and description, to add it or to edit it; a refused write keeps the form,
// `error` saying why (FR-10: worded from the problem's code by the page).
export function TodoForm({
  heading,
  initial,
  isPending,
  error,
  onSave,
  onCancel,
}: {
  heading: string;
  initial: TodoFields;
  isPending: boolean;
  error: string | null;
  onSave(fields: TodoFields): void;
  onCancel(): void;
}) {
  const [fields, setFields] = useState(initial);
  const [isTouched, setTouched] = useState(false);
  const check = todoCheck(fields);
  return (
    <form
      className={styles.detail}
      onSubmit={(e) => {
        e.preventDefault();
        setTouched(true);
        if (check.isValid && !isPending) onSave({ title: fields.title.trim(), description: fields.description.trim() });
      }}
    >
      <h2 className={styles.detailTitle}>{heading}</h2>
      <Field label={t("workbench.todo.titleField")} error={isTouched ? check.title : null}>
        {(control) => <TextInput {...control} value={fields.title} autoFocus onChange={(e) => setFields({ ...fields, title: e.target.value })} />}
      </Field>
      <Field label={t("workbench.todo.descriptionField")} error={check.description}>
        {(control) => <TextArea {...control} rows={6} value={fields.description} onChange={(e) => setFields({ ...fields, description: e.target.value })} />}
      </Field>
      {error !== null && <ErrorMessage>{t("workbench.todo.refused", { reason: error })}</ErrorMessage>}
      <div className={styles.actions}>
        <Button type="submit" variant="primary" size="sm" disabled={isPending}>
          {t("workbench.todo.save")}
        </Button>
        <Button variant="quiet" size="sm" onClick={onCancel}>
          {t("workbench.todo.cancel")}
        </Button>
      </div>
    </form>
  );
}
