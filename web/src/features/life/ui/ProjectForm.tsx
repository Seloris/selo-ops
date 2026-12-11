import { useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Field } from "../../../shared/ui/Field.tsx";
import { Select } from "../../../shared/ui/Select.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import { LifeDialog } from "./LifeDialog.tsx";
import type { LifeArea, LifeProject } from "./lifeView.ts";

// `life` FR-04: « Nouveau projet » or « Modifier le projet »: its name, its sentence, its Area and its due date.
export function ProjectForm({
  project,
  areaId,
  areas,
  isPending,
  nameError,
  error,
  onSave,
  onDelete,
  onClose,
}: {
  project: LifeProject | null;
  // The Area a new project goes in.
  areaId: number | null;
  areas: LifeArea[];
  isPending: boolean;
  nameError: string | null;
  error: string | null;
  onSave(body: { areaId: number; name: string; description: string; dueDate: string | null }): void;
  onDelete?: () => void;
  onClose(): void;
}) {
  const [name, setName] = useState(project?.name ?? "");
  const [description, setDescription] = useState(project?.description ?? "");
  const [area, setArea] = useState(String(project?.areaId ?? areaId ?? areas[0]?.id ?? ""));
  const [dueDate, setDueDate] = useState(project?.dueDate ?? "");
  const [isNameMissing, setNameMissing] = useState(false);
  return (
    <LifeDialog
      title={t(project === null ? "life.projectForm.new" : "life.projectForm.edit")}
      submitLabel={t("life.dialog.save")}
      isPending={isPending}
      error={error}
      onDelete={onDelete}
      onClose={onClose}
      onSubmit={() => {
        if (name.trim() === "") return setNameMissing(true);
        if (area === "") return;
        onSave({ areaId: Number(area), name: name.trim(), description: description.trim(), dueDate: dueDate === "" ? null : dueDate });
      }}
    >
      <Field label={t("life.projectForm.name")} error={isNameMissing ? t("life.dialog.required") : nameError}>
        {(control) => <TextInput {...control} value={name} maxLength={120} autoFocus onChange={(e) => setName(e.target.value)} />}
      </Field>
      <Field label={t("life.projectForm.description")} error={null}>
        {(control) => <TextInput {...control} value={description} maxLength={300} onChange={(e) => setDescription(e.target.value)} />}
      </Field>
      <Field label={t("life.projectForm.area")} error={areas.length === 0 ? t("life.projectForm.noArea") : null}>
        {(control) => (
          <Select {...control} value={area} required onChange={(e) => setArea(e.target.value)}>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t("life.projectForm.due")} error={null}>
        {(control) => <TextInput {...control} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />}
      </Field>
    </LifeDialog>
  );
}
