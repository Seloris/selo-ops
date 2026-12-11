import { useState } from "react";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { Field } from "../../../shared/ui/Field.tsx";
import { Select } from "../../../shared/ui/Select.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import type { TodoBody } from "../data/useLife.ts";
import { LifeDialog } from "./LifeDialog.tsx";
import styles from "./LifeDialog.module.css";
import { filingFromKey, filingKey, REPEATS, type Filing, type LifeTodo, type Repeat } from "./lifeView.ts";

// `life` FR-02: « Nouvelle to-do », or « To-do » to edit one; only the title is required.
export function TodoForm({
  todo,
  defaults,
  filingOptions,
  isPending,
  error,
  onSave,
  onDelete,
  onClose,
}: {
  todo: LifeTodo | null;
  defaults: { filing: Filing; dueDate: string | null };
  filingOptions: { value: string; label: string }[];
  isPending: boolean;
  error: string | null;
  onSave(body: TodoBody): void;
  onDelete?: () => void;
  onClose(): void;
}) {
  const [title, setTitle] = useState(todo?.title ?? "");
  const [filing, setFiling] = useState(filingKey(todo ? todo.filing : defaults.filing));
  const [dueDate, setDueDate] = useState(todo ? (todo.dueDate ?? "") : (defaults.dueDate ?? ""));
  const [reminderTime, setReminderTime] = useState(todo?.reminderTime ?? "");
  const [repeat, setRepeat] = useState<Repeat>(todo?.repeat ?? "none");
  const [isTitleMissing, setTitleMissing] = useState(false);

  return (
    <LifeDialog
      title={t(todo === null ? "life.todoForm.new" : "life.todoForm.edit")}
      submitLabel={t("life.dialog.save")}
      isPending={isPending}
      error={error}
      onDelete={onDelete}
      onClose={onClose}
      onSubmit={() => {
        if (title.trim() === "") return setTitleMissing(true);
        onSave({ title: title.trim(), filing: filingFromKey(filing), dueDate: dueDate === "" ? null : dueDate, reminderTime: reminderTime === "" ? null : reminderTime, repeat });
      }}
    >
      <Field label={t("life.todoForm.title")} error={isTitleMissing ? t("life.dialog.required") : null}>
        {(control) => <TextInput {...control} value={title} maxLength={300} autoFocus onChange={(e) => setTitle(e.target.value)} />}
      </Field>
      <Field label={t("life.filing.label")} error={null}>
        {(control) => (
          <Select {...control} value={filing} onChange={(e) => setFiling(e.target.value)}>
            {filingOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <div className={styles.pair}>
        <Field label={t("life.todoForm.due")} error={null}>
          {(control) => <TextInput {...control} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />}
        </Field>
        <Field label={t("life.todoForm.reminder")} error={null}>
          {(control) => <TextInput {...control} type="time" value={reminderTime} onChange={(e) => setReminderTime(e.target.value)} />}
        </Field>
      </div>
      <Field label={t("life.todoForm.repeat")} error={null}>
        {(control) => (
          <Select {...control} value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)}>
            {REPEATS.map((r) => (
              <option key={r} value={r}>
                {t(`life.repeat.${r}` as MessageKey)}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </LifeDialog>
  );
}
