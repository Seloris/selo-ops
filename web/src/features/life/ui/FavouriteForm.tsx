import { useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Field } from "../../../shared/ui/Field.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import { LifeDialog } from "./LifeDialog.tsx";
import type { Favourite } from "./lifeView.ts";

const isWebAddress = (url: string) => {
  try {
    return ["http:", "https:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
};

// `life` FR-05: the favourite window, « Libellé » and « Adresse »; an address that is not http or https refused under it;
// a favourite given, it edits it, with « Supprimer ».
export function FavouriteForm({
  favourite,
  isPending,
  urlError,
  error,
  onSave,
  onDelete,
  onClose,
}: {
  favourite: Favourite | null;
  isPending: boolean;
  urlError: string | null;
  error: string | null;
  onSave(body: { label: string; url: string }): void;
  onDelete?: () => void;
  onClose(): void;
}) {
  const [label, setLabel] = useState(favourite?.label ?? "");
  const [url, setUrl] = useState(favourite?.url ?? "");
  const [shown, setShown] = useState<{ label: boolean; url: boolean }>({ label: false, url: false });
  return (
    <LifeDialog
      title={t(favourite === null ? "life.favouriteForm.new" : "life.favouriteForm.edit")}
      submitLabel={t("life.dialog.save")}
      isPending={isPending}
      error={error}
      onDelete={onDelete}
      onClose={onClose}
      onSubmit={() => {
        const next = { label: label.trim() === "", url: !isWebAddress(url.trim()) };
        setShown(next);
        if (!next.label && !next.url) onSave({ label: label.trim(), url: url.trim() });
      }}
    >
      <Field label={t("life.favouriteForm.label")} error={shown.label ? t("life.dialog.required") : null}>
        {(control) => <TextInput {...control} value={label} maxLength={100} autoFocus onChange={(e) => setLabel(e.target.value)} />}
      </Field>
      <Field label={t("life.favouriteForm.url")} error={shown.url ? t("life.favouriteForm.urlInvalid") : urlError}>
        {(control) => <TextInput {...control} type="url" value={url} maxLength={2000} placeholder="https://" onChange={(e) => setUrl(e.target.value)} />}
      </Field>
    </LifeDialog>
  );
}
