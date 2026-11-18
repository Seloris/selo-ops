import { useState, type FormEvent } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import styles from "./WorkbenchParts.module.css";

// The API's bounds (`AddQueueTask`): kept here so a field never gets a 400 the form would have to map.
const TITLE_MAX = 80;
const REQUEST_MAX = 19_900;

// `workbench` FR-14: « Titre » optional, « Demande » required; « Ajouter » puts the task at the end of the file.
export function AddTaskForm({ isPending, errorText, onAdd, onCancel }: { isPending: boolean; errorText: string | null; onAdd(task: { title?: string; request: string }): void; onCancel(): void }) {
  const [title, setTitle] = useState("");
  const [request, setRequest] = useState("");
  const [isTried, setTried] = useState(false);
  const requestError = isTried && request.trim() === "" ? t("workbench.add.requestRequired") : null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (request.trim() === "") return;
    onAdd({ request: request.trim(), ...(title.trim() === "" ? {} : { title: title.trim() }) });
  };
  return (
    <form className={styles.detail} onSubmit={submit} noValidate>
      <h2 className={styles.detailTitle}>{t("workbench.queue.add")}</h2>
      <Field label={t("workbench.add.title")} error={null}>
        {(control) => <TextInput {...control} value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value)} />}
      </Field>
      <Field label={t("workbench.add.request")} error={requestError}>
        {(control) => <TextArea {...control} value={request} rows={6} maxLength={REQUEST_MAX} required onChange={(e) => setRequest(e.target.value)} />}
      </Field>
      {errorText !== null && <p className={styles.reason}>{errorText}</p>}
      <div className={styles.actions}>
        <Button type="submit" variant="primary" size="sm" disabled={isPending}>
          {t("workbench.add.submit")}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {t("workbench.remove.cancel")}
        </Button>
      </div>
    </form>
  );
}
