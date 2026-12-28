import { Fragment, useState } from "react";
import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { InfoIcon, ChevronRightIcon } from "../../../shared/ui/icons.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import { FLOW, INHERIT, isBranchName, isOutputStyle, outputStyleLabel, OFF_ON, outputStyleOptions, REVIEW_CHOICES, shownAutoArchiveOf, shownChoiceOf, shownFlowOf, shownOutputStyleOf, shownTestQueueOf, type FlowSetting } from "../../settings/ui/settingsForm.ts";
import { changedCount, flowHeadText } from "./projectSettings.ts";
import { Mono } from "./SettingsPlaces.tsx";
import styles from "./ProjectSettingsDialog.module.css";

type Settings = components["schemas"]["ProjectSeloSettings"];
type Changes = components["schemas"]["ProjectSeloSettingChanges"];

export interface SeloSettingsState {
  // undefined while read.
  settings: Settings | undefined;
  // The read's failure.
  error: string | null;
  // The choice being saved, shown at once; a failed save then shows the file's again.
  saving: Changes | undefined;
  // A failed save, said in the group whose setting it saved.
  saveError: { message: string; isChoice: boolean } | null;
  // Only the key changed, or the « Revue » chosen: the server writes its « Relecture du code » (`settings` BR-34).
  onSave: (changes: Changes) => void;
}

const flowWord = (setting: FlowSetting, value: string) => t(`settings.flow.${setting.name}.${value}` as MessageKey);
const byName = (name: string) => FLOW.filter((f) => f.name === name);
// projects FR-26: the ten flow settings in three themes; « Verbosité des agents » closes « Questions et réflexion »,
// « Branche cible » « Commits et branches », « File de test » stands before « Merge », « Archivage des sessions mergées » after.
const THEMES = [
  { title: "projects.flow.theme.questions", settings: [...byName("questions"), ...byName("reflection")], hasTarget: false, hasStyle: true },
  { title: "projects.flow.theme.commits", settings: [...byName("commits"), ...byName("singleCommit"), ...byName("commitMessage"), ...byName("worktree")], hasTarget: true, hasStyle: false },
  { title: "projects.flow.theme.reviews", settings: [...byName("review"), ...byName("codeReview"), ...byName("merge")], hasTarget: false, hasStyle: false },
] as const satisfies readonly { title: MessageKey; settings: FlowSetting[]; hasTarget: boolean; hasStyle: boolean }[];

// projects FR-26: « Revue », two cards, each with what stops the person; « Personnalisé » said while « Déroulé du travail »
// sets another « Relecture du code » (`settings` BR-34).
export function ReviewChoices({ state, name }: { state: SeloSettingsState; name: string }) {
  const { settings, saving, saveError, onSave } = state;
  if (settings === undefined) return null;
  const choice = shownChoiceOf(settings, saving);
  return (
    <>
      <fieldset className={styles.choices} disabled={settings.state === "unreadable"}>
        <legend className={styles.hidden}>{t("settings.choice.label")}</legend>
        {REVIEW_CHOICES.map((c) => (
          <label key={c} className={styles.choice}>
            <input type="radio" className={styles.radio} name={name} checked={choice === c} onChange={() => onSave({ choice: c })} />
            <span className={styles.choiceBody}>
              <b>{t(`settings.choice.${c}`)}</b>
              <span>{t(`settings.choice.${c}Desc`)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {choice === "custom" && (
        <p className={styles.note}>
          <span className={`${styles.tag} ${styles.tagWarn}`}>{t("settings.choice.custom")}</span> {t("projects.review.custom")}
        </p>
      )}
      {saveError?.isChoice && <ErrorMessage>{t("projects.settings.saveFailed", { message: saveError.message })}</ErrorMessage>}
    </>
  );
}

// projects FR-26, FR-27: « Déroulé du travail », folded by default, its head counting the settings this project sets; each
// setting « Hérité » or one of its values, with its help line.
export function FlowSettings({ state }: { state: SeloSettingsState }) {
  const [isOpen, setOpen] = useState(false);
  const { settings, saving, saveError, onSave } = state;
  if (settings === undefined) return null;
  const isUnreadable = settings.state === "unreadable";
  const reason = settings.error;
  const inherited = (label: string) => t("projects.settings.inherited", { value: label });
  const row = (setting: FlowSetting) => {
    const label = t(`settings.flow.${setting.name}.label` as MessageKey);
    const isTestedMerge = setting.key === "SELO_MERGE" && settings.isTestQueueOn;
    return (
      <div className={styles.row}>
        <div className={styles.rowText}>
          <span className={styles.rowLabel}>{label}</span>
          <span className={styles.help}>{t(isTestedMerge ? "projects.flow.help.mergeTested" : (`projects.flow.help.${setting.name}` as MessageKey))}</span>
          {setting.key === "SELO_CODE_REVIEW" && (
            <span className={styles.linked}>
              <InfoIcon />
              {t("projects.flow.linked")}
            </span>
          )}
        </div>
        <div className={styles.control}>
          <Segmented
            label={label}
            value={shownFlowOf(setting, settings, saving)}
            onChange={(v) => onSave({ [setting.key]: v === INHERIT ? null : v })}
            options={[{ value: INHERIT, label: inherited(flowWord(setting, settings.inherited[setting.key])) }, ...setting.values.map((v) => ({ value: v, label: flowWord(setting, v) }))]}
          />
        </div>
      </div>
    );
  };
  return (
    <>
      {isUnreadable && reason && (
        <ErrorMessage>
          {reason.reason === "json"
            ? reason.line !== null
              ? t("projects.flow.unreadable.json", { path: settings.path, line: reason.line, column: reason.column ?? 1 })
              : t("projects.flow.unreadable.jsonNoPosition", { path: settings.path })
            : t(`projects.flow.unreadable.${reason.reason}`, { path: settings.path })}
        </ErrorMessage>
      )}
      <button type="button" className={styles.disclose} aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
        <span className={`${styles.chev} ${isOpen ? styles.open : ""}`}>
          <ChevronRightIcon />
        </span>
        {flowHeadText(changedCount(settings))}
      </button>
      {isOpen && (
        <fieldset className={styles.fields} disabled={isUnreadable}>
          {THEMES.map((theme) => (
            <div key={theme.title} className={styles.theme}>
              <h4 className={styles.sub}>{t(theme.title)}</h4>
              {theme.settings.map((setting) => (
                <Fragment key={setting.key}>
                  {setting.key === "SELO_MERGE" && <OwnRow name="testQueue" value={shownTestQueueOf(settings, saving)} onChange={(v) => onSave({ SELO_TEST_QUEUE: v })} />}
                  {row(setting)}
                  {setting.key === "SELO_MERGE" && <OwnRow name="autoArchive" value={shownAutoArchiveOf(settings, saving)} onChange={(v) => onSave({ SELO_AUTO_ARCHIVE: v })} />}
                </Fragment>
              ))}
              {theme.hasStyle && <StyleRow settings={settings} saving={saving} onSave={onSave} />}
              {theme.hasTarget && <TargetRow settings={settings} saving={saving} onSave={onSave} />}
            </div>
          ))}
        </fieldset>
      )}
      <p className={styles.foot}>
        <Mono text={t("projects.settings.where")} />
      </p>
      {saveError && !saveError.isChoice && <ErrorMessage>{t("projects.settings.saveFailed", { message: saveError.message })}</ErrorMessage>}
      {/* `settings` BR-10: shown while the file exists and git does not ignore it. */}
      {settings.warning === "not_ignored" && (
        <p role="status" className={styles.warning}>
          {t("projects.settings.notIgnored")}
        </p>
      )}
    </>
  );
}

// projects FR-26, `settings` BR-41, BR-42: a project's own setting, « Non » (null, its key removed) or « Oui », never « Hérité ».
function OwnRow({ name, value, onChange }: { name: "testQueue" | "autoArchive"; value: (typeof OFF_ON)[number]; onChange: (value: "on" | null) => void }) {
  const label = t(`settings.flow.${name}.label`);
  return (
    <div className={styles.row}>
      <div className={styles.rowText}>
        <span className={styles.rowLabel}>{label}</span>
        <span className={styles.help}>{t(`projects.flow.help.${name}`)}</span>
      </div>
      <div className={styles.control}>
        <Segmented
          label={label}
          value={value}
          onChange={(v) => onChange(v === "on" ? "on" : null)}
          options={OFF_ON.map((v) => ({ value: v, label: t(`settings.flow.${name}.${v}`) }))}
        />
      </div>
    </div>
  );
}

// projects FR-26, `settings` BR-38: « Verbosité des agents »; a style Selo Ops does not offer is only shown, never written.
function StyleRow({ settings, saving, onSave }: { settings: Settings; saving: Changes | undefined; onSave: (changes: Changes) => void }) {
  const style = shownOutputStyleOf(settings, saving);
  const label = t("settings.outputStyle.label");
  return (
    <div className={styles.row}>
      <div className={styles.rowText}>
        <span className={styles.rowLabel}>{label}</span>
        <span className={styles.help}>{t("projects.flow.help.outputStyle")}</span>
      </div>
      <div className={styles.control}>
        <Segmented
          label={label}
          value={style}
          onChange={(v) => (v === INHERIT ? onSave({ outputStyle: null }) : isOutputStyle(v) && onSave({ outputStyle: v }))}
          options={[
            { value: INHERIT, label: t("projects.settings.inherited", { value: outputStyleLabel(settings.outputStyle.inherited) }) },
            ...outputStyleOptions(style).map((v) => ({ value: v, label: outputStyleLabel(v) })),
          ]}
        />
      </div>
    </div>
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
      <div className={styles.row}>
        <div className={styles.rowText}>
          <span className={styles.rowLabel}>{label}</span>
          <span className={styles.help}>{t("projects.flow.help.target")}</span>
        </div>
        <div className={`${styles.control} ${styles.field}`}>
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
      </div>
      {isInvalid && <ErrorMessage>{t("projects.settings.invalidBranch")}</ErrorMessage>}
    </>
  );
}
