import { useState, type CSSProperties } from "react";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { Field } from "../../../shared/ui/Field.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import { LifeDialog } from "./LifeDialog.tsx";
import styles from "./LifeDialog.module.css";
import { AREA_COLORS, colorVar, type AreaColor, type LifeArea } from "./lifeView.ts";

// `life` FR-04: « Nouvelle Area » or « Modifier l'Area »: its name and one of four colours.
export function AreaForm({
  area,
  isPending,
  nameError,
  error,
  onSave,
  onDelete,
  onClose,
}: {
  area: LifeArea | null;
  isPending: boolean;
  nameError: string | null;
  error: string | null;
  onSave(body: { name: string; color: AreaColor }): void;
  onDelete?: () => void;
  onClose(): void;
}) {
  const [name, setName] = useState(area?.name ?? "");
  const [color, setColor] = useState<AreaColor>(area?.color ?? "id-1");
  const [isNameMissing, setNameMissing] = useState(false);
  return (
    <LifeDialog
      title={t(area === null ? "life.areaForm.new" : "life.areaForm.edit")}
      submitLabel={t("life.dialog.save")}
      isPending={isPending}
      error={error}
      onDelete={onDelete}
      onClose={onClose}
      onSubmit={() => {
        if (name.trim() === "") return setNameMissing(true);
        onSave({ name: name.trim(), color });
      }}
    >
      <Field label={t("life.areaForm.name")} error={isNameMissing ? t("life.dialog.required") : nameError}>
        {(control) => <TextInput {...control} value={name} maxLength={120} autoFocus onChange={(e) => setName(e.target.value)} />}
      </Field>
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{t("life.areaForm.color")}</legend>
        <div className={styles.colors}>
          {AREA_COLORS.map((c) => (
            <label key={c} className={styles.color}>
              <input type="radio" name="area-color" value={c} checked={color === c} onChange={() => setColor(c)} />
              <span className={styles.swatch} style={{ "--swatch": colorVar(c) } as CSSProperties} aria-hidden="true" />
              {t(`life.color.${c}` as MessageKey)}
            </label>
          ))}
        </div>
      </fieldset>
    </LifeDialog>
  );
}
