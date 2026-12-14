import { useState } from "react";
import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import { FLOW, INHERIT, isBranchName, PROJECT_PRESETS, shownFlowOf, shownPresetOf, type FlowSetting } from "../../settings/ui/settingsForm.ts";
import styles from "./ProjectView.module.css";

type Settings = components["schemas"]["ProjectSeloSettings"];
type Changes = components["schemas"]["ProjectSeloSettingChanges"];

const flowWord = (setting: FlowSetting, value: string) => t(`settings.flow.${setting.name}.${value}` as MessageKey);
// « Branche cible » between « Merge » and « Réflexion », as `settings` BR-22 lists them.
const BEFORE_TARGET = FLOW.findIndex((f) => f.key === "SELO_REFLECTION");

// projects FR-26, FR-27: the project's preset, then its own flow settings, each « Hérité » or one of its values.
export function ProjectSeloSettings({
  projectName,
  settings,
  error,
  saving,
  saveError,
  onSave,
}: {
  projectName: string;
  // undefined while read.
  settings: Settings | undefined;
  // The read's failure.
  error: string | null;
  // The choice being saved, shown at once; a failed save then shows the file's again.
  saving: Changes | undefined;
  saveError: string | null;
  // Only the key changed, or the preset chosen: the server writes its values (`settings` BR-24).
  onSave: (changes: Changes) => void;
}) {
  if (error !== null) return <ErrorMessage>{error}</ErrorMessage>;
  if (settings === undefined) return null;
  const isUnreadable = settings.state === "unreadable";
  const reason = settings.error;
  const inherited = (label: string) => t("projects.settings.inherited", { value: label });
  const row = (setting: FlowSetting) => (
    <div key={setting.key} className={styles.seloSetting}>
      <span className={styles.seloSettingName}>{t(`settings.flow.${setting.name}.label` as MessageKey)}</span>
      <div className={styles.seloSettingControl}>
      <Segmented
        label={t(`settings.flow.${setting.name}.label` as MessageKey)}
        value={shownFlowOf(setting, settings, saving)}
        onChange={(v) => onSave({ [setting.key]: v === INHERIT ? null : v })}
        options={[{ value: INHERIT, label: inherited(flowWord(setting, settings.inherited[setting.key])) }, ...setting.values.map((v) => ({ value: v, label: flowWord(setting, v) }))]}
      />
      </div>
    </div>
  );
  return (
    <section className={styles.seloSettings} aria-label={t("projects.settings.title")}>
      <span className={styles.seloSettingsTitle}>{t("projects.settings.heading", { project: projectName })}</span>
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
          <span className={styles.seloSettingName}>{t("projects.settings.preset.label")}</span>
          <div className={styles.seloSettingControl}>
          <Segmented
            label={t("projects.settings.preset.label")}
            value={shownPresetOf(settings, saving)}
            onChange={(preset) => preset !== "custom" && onSave({ preset })}
            options={PROJECT_PRESETS.map((p) => ({
              value: p,
              label: t(`projects.settings.preset.${p}`),
              // `settings` BR-24: derived, never chosen.
              ...(p === "custom" ? { disabled: true, title: t("projects.settings.preset.customHint") } : {}),
            }))}
          />
          </div>
        </div>
        {FLOW.slice(0, BEFORE_TARGET).map(row)}
        <TargetRow settings={settings} saving={saving} onSave={onSave} />
        {FLOW.slice(BEFORE_TARGET).map(row)}
      </fieldset>
      <small className={styles.seloSettingsNote}>{t("projects.settings.where")}</small>
      {saveError !== null && <ErrorMessage>{t("projects.settings.saveFailed", { message: saveError })}</ErrorMessage>}
      {/* `settings` BR-10: shown while the file exists and git does not ignore it. */}
      {settings.warning === "not_ignored" && (
        <p role="status" className={styles.seloSettingsWarning}>
          {t("projects.settings.notIgnored")}
        </p>
      )}
    </section>
  );
}

// projects FR-26: « Branche cible », a branch name typed, saved once the field is left or on Entrée; emptied, « Hérité ».
// An invalid name is never sent: the text stays as typed, its reason said in French.
function TargetRow({ settings, saving, onSave }: { settings: Settings; saving: Changes | undefined; onSave: (changes: Changes) => void }) {
  const held = saving?.SELO_TARGET !== undefined ? saving.SELO_TARGET : settings.values.SELO_TARGET;
  const [typed, setTyped] = useState<string | null>(null);
  const [isInvalid, setInvalid] = useState(false);
  const save = () => {
    if (typed === null) return;
    const branch = typed.trim() === "" ? null : typed.trim();
    if (branch !== null && !isBranchName(branch)) return setInvalid(true);
    setInvalid(false);
    setTyped(null);
    if (branch !== held) onSave({ SELO_TARGET: branch });
  };
  const label = t("settings.flow.target.label");
  return (
    <>
      <div className={styles.seloSetting}>
        <span className={styles.seloSettingName}>{label}</span>
        <TextInput
          aria-label={label}
          aria-invalid={isInvalid}
          value={typed ?? held ?? ""}
          placeholder={t("projects.settings.inherited", { value: settings.inherited.SELO_TARGET ?? t("settings.flow.target.base") })}
          spellCheck={false}
          onChange={(event) => {
            setTyped(event.target.value);
            setInvalid(false);
          }}
          onBlur={save}
          onKeyDown={(event) => event.key === "Enter" && save()}
        />
      </div>
      {isInvalid && <ErrorMessage>{t("projects.settings.invalidBranch")}</ErrorMessage>}
    </>
  );
}
