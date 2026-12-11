import type { components } from "../../../api/schema.d.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Modal } from "../../../shared/ui/Modal.tsx";
import { Select } from "../../../shared/ui/Select.tsx";
import { Switch } from "../../../shared/ui/Switch.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";

type BaseBranch = components["schemas"]["BaseBranchResponse"];

// `workbench` FR-58: « Réglages du projet », its « Branche de base » chosen among the repository's local branches, saved at
// once; FR-66: its « Merge automatique », saved at once; the errors already worded by the page (FR-10).
export function ProjectSettingsDialog({
  baseBranch,
  readError,
  saving,
  saveError,
  onSave,
  automerge,
  onAutomerge,
  onClose,
}: {
  // undefined while read.
  baseBranch: BaseBranch | undefined;
  readError: string | null;
  // The branch being saved, shown at once.
  saving: string | undefined;
  saveError: string | null;
  onSave: (branch: string) => void;
  // `isOn` undefined while read; `saving` the value being saved, shown at once.
  automerge: { isOn: boolean | undefined; saving: boolean | undefined; readError: string | null; saveError: string | null };
  onAutomerge: (isOn: boolean) => void;
  onClose: () => void;
}) {
  return (
    <Modal title={t("workbench.settings.title")} closeLabel={t("workbench.settings.close")} onClose={onClose}>
      {readError !== null ? (
        <ErrorMessage>{t("workbench.settings.readFailed", { message: readError })}</ErrorMessage>
      ) : baseBranch === undefined ? (
        <LoadingState>{t("workbench.settings.loading")}</LoadingState>
      ) : (
        <>
          <Field label={t("workbench.settings.baseBranch")} error={saveError === null ? null : t("workbench.settings.saveFailed", { message: saveError })}>
            {(control) => (
              <Select {...control} value={saving ?? baseBranch.branch} disabled={saving !== undefined} onChange={(e) => e.target.value !== baseBranch.branch && onSave(e.target.value)}>
                {/* A manifest naming a branch the repository lacks still shows it, so that the field never lies. */}
                {[...new Set([baseBranch.branch, ...baseBranch.branches])].map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {baseBranch.isUncommitted && <Tag size="sm">{t("workbench.settings.uncommitted")}</Tag>}
          <p>{t("workbench.settings.baseBranchHint")}</p>
        </>
      )}
      {automerge.readError !== null ? (
        <ErrorMessage>{t("workbench.settings.automergeReadFailed", { message: automerge.readError })}</ErrorMessage>
      ) : automerge.isOn === undefined ? (
        <LoadingState>{t("workbench.settings.automergeLoading")}</LoadingState>
      ) : (
        <>
          <Switch
            label={t("workbench.settings.automerge")}
            checked={automerge.saving ?? automerge.isOn}
            disabled={automerge.saving !== undefined}
            onChange={onAutomerge}
          />
          <p>{t("workbench.settings.automergeHint")}</p>
          {automerge.saveError !== null && <ErrorMessage>{t("workbench.settings.automergeSaveFailed", { message: automerge.saveError })}</ErrorMessage>}
        </>
      )}
    </Modal>
  );
}
