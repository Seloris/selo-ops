import { useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Field } from "../../../shared/ui/Field.tsx";
import { Select } from "../../../shared/ui/Select.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import { LifeDialog } from "./LifeDialog.tsx";
import { filingFromKey, filingKey, type Filing } from "./lifeView.ts";

// `life` FR-03: « Nouvelle note », its title and its filing; a taken or invalid title said under it (`life` BR-04).
export function NoteForm({
  filing,
  filingOptions,
  isPending,
  titleError,
  error,
  onCreate,
  onClose,
}: {
  filing: Filing;
  filingOptions: { value: string; label: string }[];
  isPending: boolean;
  titleError: string | null;
  error: string | null;
  onCreate(note: { title: string; filing: Filing }): void;
  onClose(): void;
}) {
  const [title, setTitle] = useState("");
  const [key, setKey] = useState(filingKey(filing));
  const [isTitleMissing, setTitleMissing] = useState(false);
  return (
    <LifeDialog
      title={t("life.noteForm.new")}
      submitLabel={t("life.noteForm.create")}
      isPending={isPending}
      error={error}
      onClose={onClose}
      onSubmit={() => {
        if (title.trim() === "") return setTitleMissing(true);
        onCreate({ title: title.trim(), filing: filingFromKey(key) });
      }}
    >
      <Field label={t("life.noteForm.title")} error={isTitleMissing ? t("life.dialog.required") : titleError}>
        {(control) => <TextInput {...control} value={title} maxLength={120} autoFocus onChange={(e) => setTitle(e.target.value)} />}
      </Field>
      <Field label={t("life.filing.label")} error={null}>
        {(control) => (
          <Select {...control} value={key} onChange={(e) => setKey(e.target.value)}>
            {filingOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </LifeDialog>
  );
}
