import type { components } from "../../../api/schema.d.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { MODES, QUESTIONS } from "../../settings/ui/settingsForm.ts";
import styles from "./ProjectView.module.css";

type Settings = components["schemas"]["ProjectSeloSettings"];
type Changes = components["schemas"]["ProjectSeloSettingChanges"];
const INHERIT = "inherit";

// `settings` BR-08: a value the file holds that is none of the choices reads as « Hérité ».
const known = <T extends string>(choices: T[], value: string | null): T | null => choices.find((c) => c === value) ?? null;

// projects FR-26, FR-27: the project's own « Mode » and « Questions », each « Hérité » or one of its values.
export function ProjectSeloSettings({
  settings,
  error,
  saving,
  saveError,
  isNotIgnored,
  onSave,
}: {
  // undefined while read.
  settings: Settings | undefined;
  // The read's failure.
  error: string | null;
  // The choice being saved, shown at once; a failed save then shows the file's again.
  saving: Changes | undefined;
  saveError: string | null;
  // `settings` BR-10: the save that created the file found it not ignored by git.
  isNotIgnored: boolean;
  onSave: (changes: Changes) => void;
}) {
  if (error !== null) return <ErrorMessage>{error}</ErrorMessage>;
  if (settings === undefined) return null;
  const current: Changes = saving ?? { SELO_MODE: known(MODES, settings.values.SELO_MODE), SELO_QUESTIONS: known(QUESTIONS, settings.values.SELO_QUESTIONS) };
  const isUnreadable = settings.state === "unreadable";
  const reason = settings.error;
  const inherited = (label: string) => t("projects.settings.inherited", { value: label });
  return (
    <section className={styles.seloSettings} aria-label={t("projects.settings.title")}>
      <span className={styles.seloSettingsTitle}>{t("projects.settings.title")}</span>
      {isUnreadable && reason && (
        <ErrorMessage>
          {reason.reason === "json"
            ? reason.line !== null
              ? t("settings.unreadable.json", { path: settings.path, line: reason.line, column: reason.column ?? 1 })
              : t("settings.unreadable.jsonNoPosition", { path: settings.path })
            : t(`settings.unreadable.${reason.reason}`, { path: settings.path })}
        </ErrorMessage>
      )}
      <fieldset className={styles.seloSettingsRows} disabled={isUnreadable}>
        <div className={styles.seloSetting}>
          <span className={styles.seloSettingName}>{t("settings.mode.label")}</span>
          <Segmented
            label={t("settings.mode.label")}
            value={current.SELO_MODE ?? INHERIT}
            onChange={(v) => onSave({ ...current, SELO_MODE: v === INHERIT ? null : v })}
            options={[
              { value: INHERIT, label: inherited(t(`settings.mode.${settings.inherited.mode}`)) },
              ...MODES.map((m) => ({ value: m, label: t(`settings.mode.${m}`) })),
            ]}
          />
        </div>
        <div className={styles.seloSetting}>
          <span className={styles.seloSettingName}>{t("settings.questions.label")}</span>
          <Segmented
            label={t("settings.questions.label")}
            value={current.SELO_QUESTIONS ?? INHERIT}
            onChange={(v) => onSave({ ...current, SELO_QUESTIONS: v === INHERIT ? null : v })}
            options={[
              { value: INHERIT, label: inherited(t(`settings.questions.${settings.inherited.questions}`)) },
              ...QUESTIONS.map((q) => ({ value: q, label: t(`settings.questions.${q}`) })),
            ]}
          />
        </div>
      </fieldset>
      {saveError !== null && <ErrorMessage>{t("projects.settings.saveFailed", { message: saveError })}</ErrorMessage>}
      {isNotIgnored && (
        <p role="status" className={styles.seloSettingsWarning}>
          {t("projects.settings.notIgnored")}
        </p>
      )}
    </section>
  );
}
