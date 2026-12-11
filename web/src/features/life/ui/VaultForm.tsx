import { useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import styles from "./LifeDialog.module.css";

// `life-notes` FR-01: « Choisis le dossier de ton coffre », its full path and « Enregistrer »; a refusal under the path.
export function VaultForm({ path, isPending, error, onSave, onCancel }: { path: string; isPending: boolean; error: string | null; onSave(path: string): void; onCancel?: () => void }) {
  const [value, setValue] = useState(path);
  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim() !== "") onSave(value.trim());
      }}
    >
      <Field label={t("life.vaultForm.label")} error={error}>
        {(control) => <TextInput {...control} value={value} placeholder="C:\\Users\\…\\lifeos" maxLength={1000} required onChange={(e) => setValue(e.target.value)} />}
      </Field>
      <p className={styles.legend}>{t("life.vaultForm.hint")}</p>
      <div className={styles.actions}>
        {onCancel && (
          <Button variant="quiet" disabled={isPending} onClick={onCancel}>
            {t("life.dialog.cancel")}
          </Button>
        )}
        <Button type="submit" variant="primary" disabled={isPending}>
          {t("life.dialog.save")}
        </Button>
      </div>
    </form>
  );
}
