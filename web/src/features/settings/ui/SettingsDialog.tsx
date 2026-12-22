import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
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
  archivedDaysOf,
  canChooseBugMonitor,
  changesOf,
  choicesOf,
  outputStyleLabel,
  outputStyleOptions,
  presetSummary,
  previewOf,
  quotaThresholdOf,
  effortLabel,
  effortOptions,
  roleModel,
  type Catalog,
  type Role,
  type SeloSettings,
  type SettingChanges,
  type SettingsChoices,
  USER_FLOW,
  type Questions,
  vaultFoldersOf,
  type VaultRefusal,
  WHISPER_PATHS,
  type WhisperPath,
} from "./settingsForm.ts";
import { agentModelOf, launchModelOf, modelOptions, optionOf } from "./launchModels.ts";
import { comboOf, DEFAULT_DASHBOARD_SHORTCUT, DEFAULT_SHORTCUT, refusalOf, shortcutParts } from "./shortcut.ts";
import { KeyCombo } from "../../../shared/ui/KeyCombo.tsx";
import { playSound, SOUND_IDS, type SoundSettings } from "../../../shared/lib/sounds.ts";
import { EDITOR_THEMES, FONT_SIZES, NAMED_LANGUAGES, OTHER_LANGUAGES, type EditorSettings } from "../../../shared/lib/codeEditor.ts";
import { CodeEditor } from "../../../shared/ui/CodeEditor.tsx";
import { PluginVersionsSection } from "./PluginVersionsSection.tsx";
import type { PluginVersions } from "../data/usePluginVersionsQuery.ts";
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

// app FR-08: a section's title, then when its settings apply.
function SectionHead({ label, when, sub }: { label: string; when?: "now" | "next"; sub?: string }) {
  return (
    <legend className={styles.sectionHead}>
      <span className={styles.label}>{label}</span>
      {sub !== undefined && <span className={styles.sub}>{sub}</span>}
      {when !== undefined && <span className={styles.when}>{t(`settings.when.${when}`)}</span>}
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

// app FR-08 to FR-13, FR-18, FR-21, FR-43, FR-44: the person's selo settings, read from the file when the window opens, and Selo Ops' own.
export function SettingsDialog({
  settings,
  loadError,
  isSaving,
  saveError,
  refused,
  vaultRefused,
  desktopMode,
  plugins,
  onSave,
  onDesktopMode,
  onCopy,
  onClose,
}: {
  // null while the file is read.
  settings: SeloSettings | null;
  loadError: string | null;
  isSaving: boolean;
  saveError: string | null;
  // app FR-21: the Whisper paths the last save refused, as sent, each said under its field instead of saveError.
  refused: Partial<Record<WhisperPath, string>>;
  // app FR-43: why the last save refused the vault's folder, with the path sent; said under its field instead of saveError.
  vaultRefused: { path: string; code: VaultRefusal } | null;
  // `desktop` FR-11: the desktop app's mode, null outside its window; switched at once, never by « Enregistrer ».
  desktopMode: "build" | "dev" | null;
  // app FR-44: the selo plugins' versions, read apart from the file; undefined while read.
  plugins: { data: PluginVersions | undefined; error: string | null };
  onSave(changes: SettingChanges): void;
  onDesktopMode(mode: "build" | "dev"): void;
  onCopy(text: string): Promise<boolean>;
  onClose(): void;
}) {
  // The choices start from the file once it is read; the same window shows the reading, then the settings.
  const [form, setForm] = useState<{ initial: SettingsChoices; choices: SettingsChoices } | null>(null);
  if (settings !== null && form === null) {
    const initial = choicesOf(settings.values, settings.catalog, settings.seloOps, settings.outputStyle);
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
  // app FR-10, FR-13, FR-18: Selo Ops' own settings and « Verbosité des agents » are no `env` key; the former count one by one.
  const hasEnvChanges = Object.keys(changes).some((key) => key !== "seloOps" && key !== "outputStyle");
  const pending = Object.keys(changes).filter((key) => key !== "seloOps").length + Object.keys(changes.seloOps ?? {}).length;
  const setRole = (role: Role, model: string) => setChoices((c) => ({ ...c, roles: { ...c.roles, [role]: model } }));
  const setEffort = (role: Role, effort: string) => setChoices((c) => ({ ...c, efforts: { ...c.efforts, [role]: effort } }));

  const footer = (
    <div className={styles.foot}>
      {hasEnvChanges && (
        <div className={styles.preview}>
          <span className={styles.previewTitle}>{withCode(t("settings.preview.title"), "env", "env")}</span>
          <Preview settings={settings} changes={changes} />
        </div>
      )}
      {saveError !== null && Object.keys(refused).length === 0 && vaultRefused === null && <ErrorMessage>{t("settings.saveError", { message: saveError })}</ErrorMessage>}
      <div className={styles.actions}>
        <span className={styles.hint}>{pending > 0 ? tn("settings.foot.pending", pending) : null}</span>
        <Button variant="quiet" disabled={isSaving} onClick={onClose}>
          {isUnreadable ? t("settings.foot.close") : t("settings.foot.cancel")}
        </Button>
        {/* app FR-12, FR-13, FR-18: an unreadable file still saves Selo Ops' own settings. */}
        <Button variant="primary" disabled={count === 0 || isSaving} onClick={() => onSave(changes)}>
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
        {desktopMode !== null && (
          <fieldset className={styles.section}>
            <SectionHead label={t("settings.desktop.label")} when="now" />
            <div className={`${styles.option} ${styles.choice}`}>
              <span className={styles.name}>{t("settings.desktop.mode")}</span>
              <Segmented
                label={t("settings.desktop.mode")}
                value={desktopMode}
                onChange={onDesktopMode}
                options={(["build", "dev"] as const).map((m) => ({ value: m, label: t(`settings.desktop.${m}`) }))}
              />
              <span className={styles.desc}>{t("settings.desktop.desc")}</span>
            </div>
          </fieldset>
        )}
        <fieldset className={styles.section}>
          <SectionHead label={t("settings.answers.label")} when="now" />
          <div className={styles.option}>
            <Switch label={t("settings.phone.label")} checked={choices.isPhone} onChange={(isPhone) => setChoices((c) => ({ ...c, isPhone }))} />
            <span className={styles.flag}>{t("settings.phone.where")}</span>
            <span className={styles.desc}>{t("settings.phone.desc")}</span>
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
              label={t("settings.bugMonitor.label")}
              checked={choices.isBugMonitor}
              disabled={!canChooseBugMonitor(choices)}
              onChange={(isBugMonitor) => setChoices((c) => ({ ...c, isBugMonitor }))}
            />
            <span className={styles.flag}>{t("settings.bugMonitor.where")}</span>
            <span className={styles.desc}>{t("settings.bugMonitor.desc")}</span>
          </div>
          <div className={styles.option}>
            <Switch label={t("settings.autoCleanup.label")} checked={choices.isAutoCleanup} onChange={(isAutoCleanup) => setChoices((c) => ({ ...c, isAutoCleanup }))} />
            <span className={styles.flag}>{t("settings.autoCleanup.where")}</span>
            <span className={styles.desc}>{t("settings.autoCleanup.desc")}</span>
          </div>
          {/* `settings` BR-19: « Seuil de quota », `session` BR-68. */}
          <div className={styles.dictation}>
            <Field label={t("settings.quotaThreshold.label")} error={quotaThresholdOf(choices.quotaThreshold) === null ? t("settings.quotaThreshold.invalid") : null}>
              {(control) => (
                <TextInput {...control} type="number" inputMode="numeric" min={1} max={100} step={1} value={choices.quotaThreshold} onChange={(event) => setChoices((c) => ({ ...c, quotaThreshold: event.target.value }))} />
              )}
            </Field>
            <span className={styles.desc}>{t("settings.quotaThreshold.desc")}</span>
          </div>
          {/* app FR-13, `settings` BR-11, BR-12: Selo Ops' own, the same for every browser. */}
          <div className={styles.model}>
            <span className={styles.name}>{t("settings.sessionModel.label")}</span>
            <Select aria-label={t("settings.sessionModel.label")} value={optionOf(choices.sessionModel)} onChange={(event) => setChoices((c) => ({ ...c, sessionModel: launchModelOf(event.target.value) }))}>
              {modelOptions(settings.claudeCodeModel).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
            <span className={styles.desc}>{t("settings.sessionModel.desc")}</span>
          </div>
          <div className={styles.model}>
            <span className={styles.name}>{t("settings.orchestratorModel.label")}</span>
            <Select aria-label={t("settings.orchestratorModel.label")} value={optionOf(choices.orchestratorModel)} onChange={(event) => setChoices((c) => ({ ...c, orchestratorModel: agentModelOf(event.target.value) }))}>
              {modelOptions(settings.claudeCodeModel, choices.sessionModel).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
            <span className={styles.desc}>{t("settings.orchestratorModel.desc")}</span>
          </div>
          <div className={styles.model}>
            <span className={styles.name}>{t("settings.ticketModel.label")}</span>
            <Select aria-label={t("settings.ticketModel.label")} value={choices.ticketModel} onChange={(event) => setChoices((c) => ({ ...c, ticketModel: event.target.value === "sonnet" ? "sonnet" : "haiku" }))}>
              <option value="haiku">{t("settings.ticketModel.haiku")}</option>
              <option value="sonnet">{t("settings.ticketModel.sonnet")}</option>
            </Select>
            <span className={styles.desc}>{t("settings.ticketModel.desc")}</span>
          </div>
        </fieldset>
        <fieldset className={styles.section}>
          <SectionHead label={t("settings.dictation.label")} when="now" />
          {/* app FR-21, `settings` BR-07: full paths of files on this machine; a path to no file is refused under its field. */}
          <div className={styles.dictation}>
            {WHISPER_PATHS.map((which) => (
              <Field key={which} label={t(`settings.${which}.label`)} error={refused[which] !== undefined ? t("settings.whisper.notFound", { path: refused[which] }) : null}>
                {(control) => (
                  <TextInput {...control} spellCheck={false} maxLength={500} value={choices[which]} onChange={(event) => setChoices((c) => ({ ...c, [which]: event.target.value }))} />
                )}
              </Field>
            ))}
            <span className={styles.dictationDesc}>{t("settings.whisper.desc")}</span>
          </div>
        </fieldset>
        <fieldset className={styles.section}>
          <SectionHead label={t("settings.vault.label")} when="now" />
          <VaultSection path={choices.vault} refused={vaultRefused} onChange={(vault) => setChoices((c) => ({ ...c, vault }))} />
        </fieldset>
        <fieldset className={styles.section}>
          <SectionHead label={t("settings.shortcuts.label")} when="now" />
          <ShortcutField kind="switch" combo={choices.switchShortcut} other={choices.dashboardShortcut} onChange={(switchShortcut) => setChoices((c) => ({ ...c, switchShortcut }))} />
          <ShortcutField kind="dashboard" combo={choices.dashboardShortcut} other={choices.switchShortcut} onChange={(dashboardShortcut) => setChoices((c) => ({ ...c, dashboardShortcut }))} />
        </fieldset>
        <fieldset className={styles.section}>
          <SectionHead label={t("settings.sounds.label")} when="now" />
          <SoundsSection sounds={choices.sounds} onChange={(sounds) => setChoices((c) => ({ ...c, sounds }))} />
        </fieldset>
        {/* app FR-42, `settings` BR-36: Selo Ops' own, the same for every browser. */}
        <fieldset className={styles.section}>
          <SectionHead label={t("settings.editor.label")} when="now" sub={t("settings.editor.desc")} />
          <EditorSection editor={choices.editor} onChange={(editor) => setChoices((c) => ({ ...c, editor }))} />
        </fieldset>
        {/* app FR-34, `settings` BR-18: Selo Ops' own, the same for every browser. */}
        <fieldset className={styles.section}>
          <SectionHead label={t("settings.list.label")} when="now" />
          <div className={styles.dictation}>
            <Field label={t("settings.archivedDays.label")} error={archivedDaysOf(choices.archivedDays) === null ? t("settings.archivedDays.invalid") : null}>
              {(control) => (
                <TextInput {...control} type="number" inputMode="numeric" min={0} max={365} step={1} value={choices.archivedDays} onChange={(event) => setChoices((c) => ({ ...c, archivedDays: event.target.value }))} />
              )}
            </Field>
            <span className={styles.desc}>{t("settings.archivedDays.desc")}</span>
          </div>
        </fieldset>
        {/* app FR-44, FR-45: read-only, nothing to save, so no « when » line (FR-08). */}
        <fieldset className={styles.section}>
          <SectionHead label={t("settings.plugins.label")} />
          <PluginVersionsSection data={plugins.data} error={plugins.error} onCopy={onCopy} />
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
            <Switch label={t("settings.singleCommit.label")} checked={choices.isSingleCommit} disabled={isUnreadable} onChange={(isSingleCommit) => setChoices((c) => ({ ...c, isSingleCommit }))} />
            <span className={styles.flag}>
              SELO_SINGLE_COMMIT = <b>{choices.isSingleCommit ? "on" : "off"}</b>
            </span>
            <span className={styles.desc}>{t("settings.singleCommit.desc")}</span>
          </div>
          {/* `settings` BR-32: the flow settings but « Branche cible », a project's own (app FR-08). */}
          {USER_FLOW.map((f) => {
            const value = choices.flow[f.key as keyof SettingsChoices["flow"]];
            return (
              <div key={f.key} className={`${styles.option} ${styles.choice}`}>
                <span className={styles.name}>{t(`settings.flow.${f.name}.label` as MessageKey)}</span>
                <Segmented
                  label={t(`settings.flow.${f.name}.label` as MessageKey)}
                  value={value}
                  onChange={(v) => setChoices((c) => ({ ...c, flow: { ...c.flow, [f.key]: v } }))}
                  options={f.values.map((v) => ({ value: v, label: t(`settings.flow.${f.name}.${v}` as MessageKey) }))}
                />
                <span className={styles.flag}>
                  {f.key} = <b>{value}</b>
                </span>
                {f.key === "SELO_QUESTIONS" && <span className={styles.desc}>{t(`settings.questions.${value as Questions}Desc`)}</span>}
              </div>
            );
          })}
          {/* `settings` BR-38: Claude Code's own `outputStyle`, beside `env`. */}
          <div className={`${styles.option} ${styles.choice}`}>
            <span className={styles.name}>{t("settings.outputStyle.label")}</span>
            <Segmented
              label={t("settings.outputStyle.label")}
              value={choices.outputStyle}
              onChange={(outputStyle) => setChoices((c) => ({ ...c, outputStyle }))}
              options={outputStyleOptions(initial.outputStyle).map((style) => ({ value: style, label: outputStyleLabel(style) }))}
            />
            <span className={styles.flag}>
              outputStyle = <b>{choices.outputStyle}</b>
            </span>
            <span className={styles.desc}>{t("settings.outputStyle.desc")}</span>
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
                  <div className={styles.menus}>
                    <Select aria-label={t("settings.role.menu", { role: roleText(role, "") })} value={isCustom ? model : ""} onChange={(event) => setRole(role, event.target.value)}>
                      <option value="">{t("settings.role.followPreset", { model: presetOne })}</option>
                      {catalog.models.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                      {unknown !== null && <option value={unknown}>{unknown}</option>}
                    </Select>
                    <Select aria-label={t("settings.role.effortMenu", { role: roleText(role, "") })} value={choices.efforts[role]} onChange={(event) => setEffort(role, event.target.value)}>
                      <option value="">{t("settings.effort.claudeCode")}</option>
                      {effortOptions(initial.efforts[role], catalog).map((effort) => (
                        <option key={effort} value={effort}>
                          {effortLabel(effort, catalog)}
                        </option>
                      ))}
                    </Select>
                  </div>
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

// app FR-43: « Dossier du coffre », the two folders it gives, then what Selo does there; a refusal said under the field
// while it still holds the path that save sent.
function VaultSection({ path, refused, onChange }: { path: string; refused: { path: string; code: VaultRefusal } | null; onChange(path: string): void }) {
  const folders = vaultFoldersOf(path);
  const error = refused !== null && refused.path === path.trim() ? t(`life.refusal.${refused.code}`) : null;
  // The section sits far down the window's scroll: a refusal brings its field into sight, focused (app FR-43).
  // Keyed on its text, never the object, rebuilt on every render: typing in the field never takes the focus back.
  const section = useRef<HTMLDivElement>(null);
  const refusal = refused === null ? null : `${refused.code}:${refused.path}`;
  useEffect(() => {
    if (refusal === null) return;
    section.current?.scrollIntoView({ block: "center" });
    section.current?.querySelector("input")?.focus({ preventScroll: true });
  }, [refusal]);
  return (
    <div className={styles.dictation} ref={section}>
      <Field label={t("settings.vault.folder")} error={error}>
        {(control) => <TextInput {...control} spellCheck={false} maxLength={1000} placeholder={"C:\\Users\\…\\coffre"} value={path} onChange={(event) => onChange(event.target.value)} />}
      </Field>
      {folders !== null && (
        <span className={styles.dictationDesc}>
          {withCode(t("settings.vault.lifeOS"), "path", folders.lifeOS)}
          <br />
          {withCode(t("settings.vault.artefacts"), "path", folders.artefacts)}
        </span>
      )}
      <span className={styles.dictationDesc}>{t("settings.vault.desc")}</span>
    </div>
  );
}

// app FR-32: one line per event, its switch, its sound and « Tester », then the shared volume and « Ne pas déranger ».
// « Tester » plays at the volume shown, saved or not, even under « Ne pas déranger »: the person asked for it.
const SOUND_EVENTS = ["waiting", "review", "failed"] as const;

function SoundsSection({ sounds, onChange }: { sounds: SoundSettings; onChange(sounds: SoundSettings): void }) {
  const volumeId = useId();
  return (
    <>
      {SOUND_EVENTS.map((event) => (
        <div key={event} className={`${styles.option} ${styles.sound}`}>
          <Switch label={t(`settings.sounds.${event}`)} checked={sounds[event].on} onChange={(on) => onChange({ ...sounds, [event]: { ...sounds[event], on } })} />
          <Select
            aria-label={t("settings.sounds.choice", { event: t(`settings.sounds.${event}`) })}
            value={sounds[event].sound}
            onChange={(e) => onChange({ ...sounds, [event]: { ...sounds[event], sound: SOUND_IDS.find((id) => id === e.target.value) ?? sounds[event].sound } })}
          >
            {SOUND_IDS.map((id) => (
              <option key={id} value={id}>
                {t(`settings.sounds.sound.${id}`)}
              </option>
            ))}
          </Select>
          <Button size="sm" variant="quiet" onClick={() => playSound(sounds[event].sound, sounds.volume)}>
            {t("settings.sounds.test")}
          </Button>
          <span className={styles.desc}>{t(`settings.sounds.${event}Desc`)}</span>
        </div>
      ))}
      <div className={`${styles.option} ${styles.choice}`}>
        <label className={styles.name} htmlFor={volumeId}>
          {t("settings.sounds.volume")}
        </label>
        <input
          id={volumeId}
          className={styles.volume}
          type="range"
          min={0}
          max={100}
          step={5}
          value={sounds.volume}
          aria-valuetext={`${sounds.volume} %`}
          onChange={(e) => onChange({ ...sounds, volume: Number(e.target.value) })}
        />
      </div>
      <div className={styles.option}>
        <Switch label={t("settings.sounds.quiet")} checked={sounds.quiet} onChange={(quiet) => onChange({ ...sounds, quiet })} />
        <span className={styles.desc}>{t("settings.sounds.quietDesc")}</span>
      </div>
    </>
  );
}

// app FR-42: two files the preview shows, as the settings change.
const PREVIEW_SQL = `CREATE TABLE return_labels (
  id serial PRIMARY KEY,
  order_id integer NOT NULL REFERENCES orders(id),
  pdf bytea NOT NULL,
  printed_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX return_labels_order_id ON return_labels (order_id);
`;
const PREVIEW_TSX = `export function PrintReturnLabelButton({ orderId }: Props) {
  const print = usePrintReturnLabel();
  return (
    <Button variant="quiet" onClick={() => print(orderId)}>
      {t("orders.returnLabel.print")}
    </Button>
  );
}
`;
const TAB_SIZES = ["project", "2", "4"] as const;

// app FR-42: « Éditeur de code »'s settings (`settings` BR-36), the languages recognised, then a preview that follows them.
function EditorSection({ editor, onChange }: { editor: EditorSettings; onChange(editor: EditorSettings): void }) {
  const set = (patch: Partial<EditorSettings>) => onChange({ ...editor, ...patch });
  const choice = (name: string, control: ReactNode) => (
    <div className={`${styles.option} ${styles.choice}`}>
      <span className={styles.name}>{name}</span>
      {control}
    </div>
  );
  return (
    <>
      {choice(
        t("settings.editor.theme"),
        <Select aria-label={t("settings.editor.theme")} value={editor.theme} onChange={(e) => set({ theme: EDITOR_THEMES.find((th) => th === e.target.value) ?? editor.theme })}>
          {EDITOR_THEMES.map((th) => (
            <option key={th} value={th}>
              {t(`app.editor.theme.${th}`)}
            </option>
          ))}
        </Select>,
      )}
      {choice(
        t("settings.editor.fontSize"),
        <Select aria-label={t("settings.editor.fontSize")} value={String(editor.fontSize)} onChange={(e) => set({ fontSize: Number(e.target.value) })}>
          {FONT_SIZES.map((size) => (
            <option key={size} value={size}>
              {t("settings.editor.fontSizeValue", { size })}
            </option>
          ))}
        </Select>,
      )}
      {choice(
        t("settings.editor.tabSize"),
        <Segmented
          label={t("settings.editor.tabSize")}
          value={String(editor.tabSize) as (typeof TAB_SIZES)[number]}
          onChange={(v) => set({ tabSize: v === "project" ? "project" : v === "2" ? 2 : 4 })}
          options={TAB_SIZES.map((v) => ({ value: v, label: v === "project" ? t("settings.editor.tabSize.project") : v }))}
        />,
      )}
      <div className={styles.option}>
        <Switch label={t("settings.editor.wordWrap")} checked={editor.isWordWrap} onChange={(isWordWrap) => set({ isWordWrap })} />
      </div>
      <div className={styles.option}>
        <Switch label={t("settings.editor.minimap")} checked={editor.hasMinimap} onChange={(hasMinimap) => set({ hasMinimap })} />
      </div>
      {choice(
        t("settings.editor.diff"),
        <Segmented label={t("settings.editor.diff")} value={editor.diff} onChange={(diff) => set({ diff })} options={(["side-by-side", "inline"] as const).map((v) => ({ value: v, label: t(`settings.editor.diff.${v}`) }))} />,
      )}
      {choice(
        t("settings.editor.keys"),
        <Segmented label={t("settings.editor.keys")} value={editor.keys} onChange={(keys) => set({ keys })} options={(["vscode", "vim"] as const).map((v) => ({ value: v, label: t(`settings.editor.keys.${v}`) }))} />,
      )}
      <div className={styles.option}>
        <Switch label={t("settings.editor.formatOnValidate")} checked={editor.isFormatOnValidate} onChange={(isFormatOnValidate) => set({ isFormatOnValidate })} />
        <span className={styles.desc}>{t("settings.editor.formatOnValidateDesc")}</span>
      </div>
      <div className={styles.languages}>
        <span className={styles.label}>{t("settings.editor.languages")}</span>
        <div className={styles.tags}>
          {NAMED_LANGUAGES.map((name) => (
            <Tag key={name} size="sm">
              {name}
            </Tag>
          ))}
          <Tag size="sm">{t("settings.editor.otherLanguages", { count: OTHER_LANGUAGES })}</Tag>
        </div>
      </div>
      <div className={styles.languages}>
        <span className={styles.label}>{t("settings.editor.preview")}</span>
        <div className={styles.editorPreview}>
          <CodeEditor path="preview/0007_return_labels.sql" value={PREVIEW_SQL} settings={editor} isReadOnly label="0007_return_labels.sql" />
        </div>
        <div className={styles.editorPreview}>
          <CodeEditor path="preview/PrintReturnLabelButton.tsx" value={PREVIEW_TSX} settings={editor} isReadOnly label="PrintReturnLabelButton.tsx" />
        </div>
      </div>
    </>
  );
}

// app FR-26: the swap's combination, captured from the keys typed in its field once « Modifier » is pressed; a refused one
// said under the field (`settings` BR-13). Échap and Tab are taken here, so the window stays open and the focus stays.
// app FR-26: each shortcut's texts and default, the swap's (`settings` BR-13) and the Dashboard Projet's (BR-16).
const SHORTCUTS = {
  switch: { label: "settings.shortcut.switch", desc: "settings.shortcut.desc", captureDesc: "settings.shortcut.captureDesc", field: "settings.shortcut.field", byDefault: DEFAULT_SHORTCUT },
  dashboard: { label: "settings.shortcut.dashboard", desc: "settings.shortcut.dashboardDesc", captureDesc: "settings.shortcut.dashboardCaptureDesc", field: "settings.shortcut.dashboardField", byDefault: DEFAULT_DASHBOARD_SHORTCUT },
} as const;

function ShortcutField({ kind, combo, other, onChange }: { kind: keyof typeof SHORTCUTS; combo: string; other: string; onChange(combo: string): void }) {
  const texts = SHORTCUTS[kind];
  const [isCapturing, setCapturing] = useState(false);
  const [refusal, setRefusal] = useState<"bare" | "taken" | "same" | null>(null);
  const fieldRef = useRef<HTMLSpanElement>(null);
  const refusalId = useId();
  const capture = () => {
    setRefusal(null);
    setCapturing(true);
    fieldRef.current?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>) => {
    if (!isCapturing) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        capture();
      }
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) return setCapturing(false);
    const next = comboOf(e);
    if (next === null) return;
    const reason = refusalOf(next, other);
    setRefusal(reason);
    if (reason !== null) return;
    onChange(next);
    setCapturing(false);
  };
  return (
    <div className={styles.shortcut}>
      <div className={styles.shortcutRow}>
        <span className={styles.name}>{t(texts.label)}</span>
        <span
          ref={fieldRef}
          className={isCapturing ? `${styles.keycap} ${styles.capturing}` : styles.keycap}
          tabIndex={0}
          role="button"
          aria-label={t(texts.field, { combo: shortcutParts(combo).join(" + ") })}
          aria-describedby={refusal !== null ? refusalId : undefined}
          onKeyDown={onKeyDown}
          onBlur={() => setCapturing(false)}
        >
          {isCapturing ? <span className={styles.hint}>{t("settings.shortcut.capturing")}</span> : <KeyCombo parts={shortcutParts(combo)} />}
        </span>
        {isCapturing ? (
          <Button size="sm" variant="quiet" onMouseDown={(e) => e.preventDefault()} onClick={() => setCapturing(false)}>
            {t("settings.shortcut.cancel")}
          </Button>
        ) : (
          <>
            <Button size="sm" variant="quiet" onClick={capture}>
              {t("settings.shortcut.change")}
            </Button>
            <Button size="sm" variant="ghost" 
              disabled={combo === texts.byDefault}
              onClick={() => {
                // `settings` BR-16: the default is refused too while the other row holds it.
                const reason = texts.byDefault === other ? "same" : null;
                setRefusal(reason);
                if (reason === null) onChange(texts.byDefault);
              }}
            >
              {t("settings.shortcut.default")}
            </Button>
          </>
        )}
      </div>
      {refusal !== null && (
        <span id={refusalId} className={styles.refusal} role="alert">
          {t(`settings.shortcut.${refusal}`)}
        </span>
      )}
      <span className={styles.dictationDesc}>{isCapturing ? t(texts.captureDesc) : t(texts.desc)}</span>
    </div>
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
