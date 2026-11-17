import { useState, type ReactNode } from "react";
import { t, tn, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { UndoIcon, WarningIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Modal } from "../../../shared/ui/Modal.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { Select } from "../../../shared/ui/Select.tsx";
import { Switch } from "../../../shared/ui/Switch.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import {
  canChooseWorkerCheck,
  changesOf,
  choicesOf,
  presetSummary,
  previewOf,
  roleModel,
  type Catalog,
  type Role,
  type SeloSettings,
  type SettingChanges,
  type SettingsChoices,
  WAIT_PRESETS,
  waitSecondsOf,
} from "./settingsForm.ts";
import styles from "./SettingsDialog.module.css";

// The agent each role runs, as selo names it.
const AGENTS: Record<Role, string> = {
  planner: "Plan",
  implementer: "general-purpose",
  reviewer: "selo-flow:reviewer",
  runner: "selo-flow:runner",
  explorer: "Explore",
};
const roleText = (role: Role, part: "" | "Use") => t(`settings.role.${role}${part}` as MessageKey);
const presetLabel = (id: string) => (id === "standard" || id === "lean" ? t(`settings.preset.${id}`) : id);
const roleList = new Intl.ListFormat("fr", { type: "conjunction" });
// app FR-08: what a preset sets, from the catalog the API serves: « opus pour planifier et relire ; … ».
const presetText = (preset: string, catalog: Catalog) =>
  t("settings.preset.sets", {
    groups: presetSummary(preset, catalog)
      .map((g) => t("settings.preset.group", { model: g.model, roles: roleList.format(g.roles.map((r) => roleText(r, "").toLocaleLowerCase("fr"))) }))
      .join(" ; "),
  });

// app FR-18: « 1 min », « 9 min 30 ».
const waitLabel = (seconds: number) =>
  seconds % 60 === 0 ? t("settings.wait.minutes", { minutes: seconds / 60 }) : t("settings.wait.minutesSeconds", { minutes: Math.floor(seconds / 60), seconds: seconds % 60 });

// app FR-08: a section's title, then when its settings apply.
function SectionHead({ label, when, sub }: { label: string; when: "now" | "next"; sub?: string }) {
  return (
    <legend className={styles.sectionHead}>
      <span className={styles.label}>{label}</span>
      {sub !== undefined && <span className={styles.sub}>{sub}</span>}
      <span className={styles.when}>{t(`settings.when.${when}`)}</span>
    </legend>
  );
}

// A message with one placeholder shown as code (a path, `env`).
function withCode(text: string, name: string, code: string): ReactNode {
  const [before, after] = text.split(`{${name}}`);
  return (
    <>
      {before}
      <code className={styles.code}>{code}</code>
      {after}
    </>
  );
}

// app FR-08 to FR-13, FR-18: the person's selo settings, read from the file when the window opens, and Selo Ops' own.
export function SettingsDialog({
  settings,
  loadError,
  isSaving,
  saveError,
  onSave,
  onClose,
}: {
  // null while the file is read.
  settings: SeloSettings | null;
  loadError: string | null;
  isSaving: boolean;
  saveError: string | null;
  onSave(changes: SettingChanges): void;
  onClose(): void;
}) {
  // The choices start from the file once it is read; the same window shows the reading, then the settings.
  const [form, setForm] = useState<{ initial: SettingsChoices; choices: SettingsChoices } | null>(null);
  if (settings !== null && form === null) {
    const initial = choicesOf(settings.values, settings.catalog, settings.seloOps);
    setForm({ initial, choices: initial });
  }
  if (settings === null || form === null) {
    return (
      <Modal title={t("settings.dialog.title")} closeLabel={t("settings.dialog.close")} onClose={onClose}>
        {loadError !== null ? <ErrorMessage>{t("settings.dialog.loadError", { message: loadError })}</ErrorMessage> : <LoadingState>{t("settings.dialog.loading")}</LoadingState>}
      </Modal>
    );
  }
  const { catalog, path } = settings;
  const { initial, choices } = form;
  const setChoices = (update: (c: SettingsChoices) => SettingsChoices) => setForm((f) => f && { ...f, choices: update(f.choices) });
  const isUnreadable = settings.state === "unreadable";
  const changes = changesOf(initial, choices, catalog);
  const count = Object.keys(changes).length;
  // app FR-13, FR-18: Selo Ops' own settings are no `env` key; they count one by one.
  const hasEnvChanges = Object.keys(changes).some((key) => key !== "seloOps");
  const pending = Object.keys(changes).filter((key) => key !== "seloOps").length + Object.keys(changes.seloOps ?? {}).length;
  // app FR-18: « Autre » out of `settings` BR-06's bounds is refused under its field, « Enregistrer » disabled meanwhile.
  const isWaitInvalid = waitSecondsOf(choices) === null;
  const setRole = (role: Role, model: string) => setChoices((c) => ({ ...c, roles: { ...c.roles, [role]: model } }));

  const footer = (
    <div className={styles.foot}>
      {hasEnvChanges && (
        <div className={styles.preview}>
          <span className={styles.previewTitle}>{withCode(t("settings.preview.title"), "env", "env")}</span>
          <Preview settings={settings} changes={changes} />
        </div>
      )}
      {saveError !== null && <ErrorMessage>{t("settings.saveError", { message: saveError })}</ErrorMessage>}
      <div className={styles.actions}>
        <span className={styles.hint}>{pending > 0 ? tn("settings.foot.pending", pending) : null}</span>
        <Button variant="quiet" disabled={isSaving} onClick={onClose}>
          {isUnreadable ? t("settings.foot.close") : t("settings.foot.cancel")}
        </Button>
        {/* app FR-12, FR-13, FR-18: an unreadable file still saves Selo Ops' own settings. */}
        <Button variant="primary" disabled={count === 0 || isWaitInvalid || isSaving} onClick={() => onSave(changes)}>
          {isSaving ? t("settings.foot.saving") : t("settings.foot.save")}
        </Button>
      </div>
    </div>
  );

  return (
    <Modal title={t("settings.dialog.title")} closeLabel={t("settings.dialog.close")} footer={footer} onClose={onClose}>
      <div className={styles.window}>
        <p className={styles.where}>
          {t("settings.dialog.where")} <span className={styles.sep}>·</span> <code className={styles.code}>{path}</code>
        </p>
        {isUnreadable && settings.error && (
          <div className={styles.alert} role="alert">
            <WarningIcon />
            <div>
              <b>{t("settings.unreadable.title")}</b>{" "}
              {withCode(
                settings.error.reason === "json"
                  ? settings.error.line !== null
                    ? t("settings.unreadable.json", { line: settings.error.line, column: settings.error.column ?? 1 })
                    : t("settings.unreadable.jsonNoPosition")
                  : t(`settings.unreadable.${settings.error.reason}`),
                "path",
                path,
              )}{" "}
              {t("settings.unreadable.fix")}
            </div>
          </div>
        )}
        <fieldset className={styles.section}>
          <SectionHead label={t("settings.answers.label")} when="now" />
          <div className={styles.option}>
            <Switch label={t("settings.phone.label")} checked={choices.isPhone} onChange={(isPhone) => setChoices((c) => ({ ...c, isPhone }))} />
            <span className={styles.flag}>{t("settings.phone.where")}</span>
            <span className={styles.desc}>{t("settings.phone.desc")}</span>
          </div>
          {/* Settable while the switch is off: it applies once the phone mode is on again. */}
          <div className={styles.wait}>
            <span className={styles.name}>{t("settings.wait.label")}</span>
            <Segmented
              label={t("settings.wait.label")}
              value={choices.waitChoice}
              onChange={(waitChoice) => setChoices((c) => ({ ...c, waitChoice }))}
              options={[...WAIT_PRESETS.map((s) => ({ value: String(s), label: waitLabel(s) })), { value: "other", label: t("settings.wait.other") }]}
            />
            {choices.waitChoice === "other" && (
              <div className={styles.waitOther}>
                <Field label={t("settings.wait.seconds")} error={isWaitInvalid ? t("settings.wait.invalid") : null}>
                  {(control) => (
                    <TextInput {...control} inputMode="numeric" value={choices.waitOther} onChange={(event) => setChoices((c) => ({ ...c, waitOther: event.target.value }))} />
                  )}
                </Field>
              </div>
            )}
          </div>
        </fieldset>
        <fieldset className={styles.section}>
          <SectionHead label={t("settings.launch.label")} when="now" />
          <div className={styles.option}>
            <Switch label={t("settings.cliLaunch.label")} checked={choices.isCliLaunch} onChange={(isCliLaunch) => setChoices((c) => ({ ...c, isCliLaunch }))} />
            <span className={styles.flag}>{t("settings.cliLaunch.where")}</span>
            <span className={styles.desc}>{t("settings.cliLaunch.desc")}</span>
          </div>
          <div className={styles.option}>
            <Switch
              label={t("settings.workerCheck.label")}
              checked={choices.isWorkerCheck}
              disabled={!canChooseWorkerCheck(choices)}
              onChange={(isWorkerCheck) => setChoices((c) => ({ ...c, isWorkerCheck }))}
            />
            <span className={styles.flag}>{t("settings.workerCheck.where")}</span>
            <span className={styles.desc}>{t("settings.workerCheck.desc")}</span>
          </div>
        </fieldset>
        <fieldset className={styles.section}>
          <SectionHead label={t("settings.dictation.label")} when="now" />
          {/* app FR-21, `settings` BR-07: a saved key is never shown, only that there is one. */}
          <div className={styles.dictation}>
            {choices.hasOpenaiKey ? (
              <div className={styles.keySaved}>
                <span className={styles.name}>{t("settings.openaiKey.label")}</span>
                <span className={styles.flag}>{t("settings.openaiKey.saved")}</span>
                <Button variant="quiet" size="sm" onClick={() => setChoices((c) => ({ ...c, hasOpenaiKey: false }))}>
                  {t("settings.openaiKey.remove")}
                </Button>
              </div>
            ) : (
              <Field label={t("settings.openaiKey.label")} error={null}>
                {(control) => (
                  <TextInput
                    {...control}
                    type="password"
                    autoComplete="new-password"
                    spellCheck={false}
                    maxLength={200}
                    value={choices.openaiKey}
                    onChange={(event) => setChoices((c) => ({ ...c, openaiKey: event.target.value }))}
                  />
                )}
              </Field>
            )}
            <span className={styles.dictationDesc}>{t("settings.openaiKey.desc")}</span>
          </div>
        </fieldset>
        <fieldset className={styles.section} disabled={isUnreadable}>
          <SectionHead label={t("settings.work.label")} when="next" />
          <div className={styles.option}>
            <Switch label={t("settings.routing.label")} checked={choices.isRouting} disabled={isUnreadable} onChange={(isRouting) => setChoices((c) => ({ ...c, isRouting }))} />
            <span className={styles.flag}>
              SELO_ROUTING = <b>{choices.isRouting ? "on" : "off"}</b>
            </span>
            <span className={styles.desc}>{t("settings.routing.desc")}</span>
          </div>
          <div className={styles.option}>
            <Switch
              label={t("settings.commit.label")}
              checked={choices.isAutoCommit}
              disabled={isUnreadable}
              onChange={(isAutoCommit) => setChoices((c) => ({ ...c, isAutoCommit }))}
            />
            <span className={styles.flag}>
              SELO_COMMIT = <b>{choices.isAutoCommit ? "auto" : "ask"}</b>
            </span>
            <span className={styles.desc}>{t("settings.commit.desc")}</span>
          </div>
          <div className={styles.option}>
            <Switch label={t("settings.pilot.label")} checked={choices.isAutoPilot} disabled={isUnreadable} onChange={(isAutoPilot) => setChoices((c) => ({ ...c, isAutoPilot }))} />
            <span className={styles.flag}>
              SELO_PILOT = <b>{choices.isAutoPilot ? "auto" : "ask"}</b>
            </span>
            <span className={styles.desc}>{t("settings.pilot.desc")}</span>
          </div>
          <div className={styles.option}>
            <Switch label={t("settings.land.label")} checked={choices.isAutoLand} disabled={isUnreadable} onChange={(isAutoLand) => setChoices((c) => ({ ...c, isAutoLand }))} />
            <span className={styles.flag}>
              SELO_LAND = <b>{choices.isAutoLand ? "auto" : "ask"}</b>
            </span>
            <span className={styles.desc}>{t("settings.land.desc")}</span>
          </div>
        </fieldset>
        <fieldset className={styles.section} disabled={isUnreadable}>
          <SectionHead label={t("settings.models.label")} sub={t("settings.models.sub")} when="next" />
          <div className={styles.preset}>
            <span className={styles.name}>
              {t("settings.preset.label")} <span className={styles.key}>SELO_MODELS</span>
            </span>
            <Segmented
              label={t("settings.preset.label")}
              value={choices.preset}
              onChange={(preset) => setChoices((c) => ({ ...c, preset }))}
              options={catalog.presets.map((p) => ({ value: p.id, label: presetLabel(p.id) }))}
            />
            <span className={styles.presetDesc}>
              {catalog.presets.map((p) => (
                <span key={p.id}>
                  <b>{presetLabel(p.id)}</b> {presetText(p.id, catalog)}{" "}
                </span>
              ))}
            </span>
          </div>
          <div className={styles.roles}>
            {catalog.roles.map((role) => {
              const { model, isCustom } = roleModel(choices, role, catalog);
              const presetOne = roleModel({ ...choices, roles: { ...choices.roles, [role]: "" } }, role, catalog).model;
              // app FR-09: a model the menu does not offer, as the file holds it, stays one of its choices.
              const unknown = initial.roles[role] !== "" && !(catalog.models as string[]).includes(initial.roles[role]) ? initial.roles[role] : null;
              return (
                <div key={role} className={isCustom ? `${styles.role} ${styles.custom}` : styles.role}>
                  <span className={styles.name}>
                    {roleText(role, "")} <span className={styles.key}>{role}</span>
                    {isCustom && <Tag color="var(--accent)">{t("settings.role.custom")}</Tag>}
                  </span>
                  <span className={styles.agent}>
                    <code className={styles.code}>{AGENTS[role]}</code> · {roleText(role, "Use")}
                  </span>
                  <Select aria-label={t("settings.role.menu", { role: roleText(role, "") })} value={isCustom ? model : ""} onChange={(event) => setRole(role, event.target.value)}>
                    <option value="">{t("settings.role.followPreset", { model: presetOne })}</option>
                    {catalog.models.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                    {unknown !== null && <option value={unknown}>{unknown}</option>}
                  </Select>
                  <span className={styles.slot}>
                    {isCustom && (
                      <IconButton label={t("settings.role.reset")} onClick={() => setRole(role, "")}>
                        <UndoIcon />
                      </IconButton>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </fieldset>
      </div>
    </Modal>
  );
}

// app FR-10: the SELO_ keys `env` will hold, a new or changed value marked.
function Preview({ settings, changes }: { settings: SeloSettings; changes: SettingChanges }) {
  const lines = previewOf(settings.values, changes);
  if (lines.length === 0) return <p className={styles.hint}>{t("settings.preview.empty")}</p>;
  return (
    <pre className={styles.env}>
      {lines.map((line, i) => (
        <span key={line.key}>
          {`"${line.key}": `}
          <span className={styles[line.mark]}>{JSON.stringify(line.value)}</span>
          {i < lines.length - 1 ? ",\n" : ""}
        </span>
      ))}
    </pre>
  );
}
