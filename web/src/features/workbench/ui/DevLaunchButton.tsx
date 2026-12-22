import { useState, type ReactNode } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Dropdown, DropdownItem, DropdownNote, DropdownSeparator } from "../../../shared/ui/Dropdown.tsx";
import { BranchIcon, CheckIcon, CommitIcon, FlaskIcon, GaugeIcon, LaneIcon, MockupIcon, ModelIcon, NoBrowserIcon, QuestionMarkIcon } from "../../../shared/ui/icons.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { Select } from "../../../shared/ui/Select.tsx";
import { Switch } from "../../../shared/ui/Switch.tsx";
import { launchModelOf, modelLabel, optionOf, presetModelOptions } from "../../settings/ui/launchModels.ts";
import { effortLabel } from "../../settings/ui/settingsForm.ts";
import { devLaunchFlags, devLaunchOf, effortSummaryOf, EMPTY_DEV_LAUNCH, GRILL_FLAG, heldEffortReason, heldModelReason, initialModeOf, isModeShut, orchestratorLaunchOf, type DevLane, type LaunchMode, type DevLaunch, type DevLaunchDefaults, type DevLaunchForm, type DevPlace } from "./devLaunch.ts";
import { launchTestHint, testSentOf } from "./testChoice.ts";
import styles from "./DevLaunchButton.module.css";

// `workbench` FR-53: a dev launch button made double: its main part launches with the defaults (`launch` undefined), its
// chevron opens the launch settings of this launch only, reset at each opening. `isDetailsOnly`: Modèle, Effort, single commit,
// no browser and the grill alone (an « Action suivante », sessions-live FR-149, whose command holds the lane). `isBlocked`: focusable, its reason
// read (`sessions-live` FR-107), the menu shut; `disabled`: both parts disabled. `place`: an « Action suivante » (sessions-live
// FR-149), launched where FR-66 says, « Modèle » and « Effort » held in this session.
export function DevLaunchButton({
  label,
  icon,
  ariaLabel,
  variant = "quiet",
  size = "sm",
  align = "end",
  disabled = false,
  isBlocked = false,
  title,
  describedBy,
  defaults,
  summary,
  isDetailsOnly = false,
  grillHeld = null,
  place,
  checkoutBranch,
  orchestrator,
  isTested,
  onLaunch,
}: {
  label: string;
  icon?: ReactNode;
  ariaLabel?: string;
  variant?: "primary" | "quiet";
  size?: "sm" | "md";
  align?: "start" | "end";
  disabled?: boolean;
  isBlocked?: boolean;
  title?: string | undefined;
  describedBy?: string | undefined;
  // Unread settings: the chevron stays shut.
  defaults: DevLaunchDefaults | undefined;
  // What goes, as the menu's grey line starts it: « Confié à l'agent dev : « #47 … » »; a function: the whole line, of
  // the choices made and the place picked.
  summary: string | ((launch: DevLaunch | undefined, place: DevPlace | undefined) => string);
  isDetailsOnly?: boolean;
  // Why « Me griller avant » is disabled: an « Action suivante » that runs no grill.
  grillHeld?: string | null;
  // `initial`: the default place; `choice`: FR-66's two places and FR-183's two targets at the menu's top, the default chosen (the detail).
  place?: { initial: DevPlace; choice?: { hereReason: string | null; items: Record<DevPlace, { label: string; hint: string }>; launchLabels: Record<DevPlace, string> } };
  // `dev-agent` BR-12: a ticket's launch, its project's base branch: offers « Sur le checkout ({branch}) ».
  checkoutBranch?: string | undefined;
  // FR-67: a ticket's launch, « Agent dev » or « Orchestrateur » at the menu's top. `devBlock`: why its dev agent cannot
  // take it (the main part disabled, the chevron opening on « Orchestrateur »); `block`: why no orchestrator can start
  // (`sessions-live` FR-60); `subject`: « #n titre », for the grey line.
  orchestrator?: { devBlock: string | null; block: string | null; project: string; subject: string } | undefined;
  // FR-84: a ticket's launch in a project whose « File de test » is on, the choice it has; undefined: no switch.
  isTested?: boolean | undefined;
  // `isTested`: « Passer par la file de test », only once changed.
  onLaunch(launch: DevLaunch | undefined, place: DevPlace | undefined, mode?: "orchestrator", isTested?: boolean): void;
}) {
  const [isOpen, setOpen] = useState(false);
  const [form, setForm] = useState<DevLaunchForm>(EMPTY_DEV_LAUNCH);
  const [picked, setPicked] = useState<DevPlace | undefined>(place?.initial);
  const [mode, setMode] = useState<LaunchMode>("dev");
  // Undefined while untouched.
  const [pickedTest, setPickedTest] = useState<boolean | undefined>(undefined);
  const set = (change: Partial<DevLaunchForm>) => setForm((f) => ({ ...f, ...change }));
  const devBlock = orchestrator?.devBlock ?? null;
  const isShut = disabled || isBlocked || defaults === undefined || isModeShut(devBlock, orchestrator?.block ?? null);
  const toggle = () => {
    if (!isOpen) {
      setForm(EMPTY_DEV_LAUNCH);
      setPickedTest(undefined);
      setPicked(place?.initial);
      setMode(orchestrator ? initialModeOf(devBlock, orchestrator.block) : "dev");
    }
    setOpen(!isOpen);
  };
  const isOrchestrator = orchestrator !== undefined && mode === "orchestrator";
  const launch = defaults && (isOrchestrator ? orchestratorLaunchOf(form, defaults) : devLaunchOf(form, defaults, picked));
  const testSent = testSentOf(pickedTest, isTested, launch);
  const shownTest = pickedTest ?? isTested;
  const testRow = shownTest !== undefined && launch?.checkout !== true && (
    <div className={styles.row}>
      <FlaskIcon />
      <Switch label={t("workbench.testChoice.label")} checked={shownTest} onChange={setPickedTest} />
      <span className={styles.hint}>{launchTestHint(shownTest)}</span>
    </div>
  );
  const modelHeld = heldModelReason(picked);
  const effortHeld = heldEffortReason(picked);
  const effortSummary = defaults ? effortSummaryOf(launch, defaults) : null;
  // The options as pilot reads them, then the model and the effort.
  const tail = [
    devLaunchFlags(launch).join(" "),
    ...(launch?.model === undefined || defaults === undefined ? [] : [modelLabel(launch.model, defaults.claudeCodeModel)]),
    ...(effortSummary === null ? [] : [effortSummary]),
    ...(launch?.checkout ? [t("workbench.devLaunch.checkoutSummary")] : []),
  ].filter((part) => part !== "");
  const lanes: { value: DevLane; label: string; disabled?: boolean; title?: string }[] = [
    { value: "agent", label: t("workbench.devLaunch.lane.agent") },
    { value: "fastlane", label: t("workbench.devLaunch.lane.fastlane") },
    { value: "blueprint", label: t("workbench.devLaunch.lane.blueprint") },
  ];
  return (
    <span className={styles.split}>
      <Button
        variant={variant}
        size={size}
        disabled={disabled || devBlock !== null}
        aria-disabled={isBlocked || undefined}
        title={title ?? devBlock ?? undefined}
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        onClick={() => {
          if (!isBlocked) onLaunch(undefined, place?.initial);
        }}
      >
        {icon}
        {label}
      </Button>
      <Dropdown
        trigger={null}
        triggerLabel={t("workbench.devLaunch.open", { label })}
        size="sm"
        align={align}
        isFloating
        {...(variant === "primary" ? { tone: "primary" as const } : {})}
        disabled={isShut}
        isOpen={isOpen && !isShut}
        onToggle={toggle}
        onClose={() => setOpen(false)}
        closeLabel={t("workbench.devLaunch.close")}
        panelLabel={t("workbench.devLaunch.menu")}
      >
        {defaults && (
          <div className={styles.menu}>
            {place?.choice && (
              <>
                {(Object.keys(place.choice.items) as DevPlace[]).map((p) => (
                  <DropdownItem
                    key={p}
                    icon={picked === p ? <CheckIcon /> : null}
                    label={place.choice?.items[p].label ?? ""}
                    hint={p === "here" ? (place.choice?.hereReason ?? place.choice?.items.here.hint) : place.choice?.items[p].hint}
                    disabled={p === "here" && place.choice?.hereReason !== null}
                    onSelect={() => setPicked(p)}
                  />
                ))}
                <DropdownSeparator />
              </>
            )}
            {orchestrator && (
              <>
                <DropdownItem
                  icon={isOrchestrator ? null : <CheckIcon />}
                  label={t("workbench.devLaunch.mode.dev")}
                  hint={devBlock ?? t("workbench.devLaunch.mode.devHint", { project: orchestrator.project })}
                  disabled={devBlock !== null}
                  onSelect={() => setMode("dev")}
                />
                <DropdownItem
                  icon={isOrchestrator ? <CheckIcon /> : null}
                  label={
                    <>
                      {t("workbench.devLaunch.mode.orchestrator")} <span className={styles.orchestratorTag}>{t("sessions.lane.orchestrator")}</span>
                    </>
                  }
                  hint={orchestrator.block ?? t("workbench.devLaunch.mode.orchestratorHint")}
                  disabled={orchestrator.block !== null}
                  onSelect={() => setMode("orchestrator")}
                />
                <DropdownSeparator />
              </>
            )}
            {isOrchestrator ? (
              <>
                <div className={styles.orchestratorNote}>
                  {t("workbench.devLaunch.orchestratorNote", { project: orchestrator.project })}
                  <ul>
                    <li>{t("workbench.devLaunch.orchestratorNote.split")}</li>
                    <li>{t("workbench.devLaunch.orchestratorNote.children")}</li>
                    <li>{t("workbench.devLaunch.orchestratorNote.relay")}</li>
                  </ul>
                </div>
                {testRow}
              </>
            ) : (
              <>
                <DropdownNote>{t("workbench.devLaunch.note")}</DropdownNote>
                <div className={styles.group}>
                  <span className={styles.name}>
                    <LaneIcon />
                    {t("workbench.devLaunch.lane")}
                    {form.lane !== "agent" && <code className={styles.flag}>--{form.lane}</code>}
                  </span>
                  <Segmented label={t("workbench.devLaunch.lane")} options={lanes} value={form.lane} onChange={(lane) => set({ lane })} />
                </div>
                {testRow}
                <div className={styles.row}>
                  <MockupIcon />
                  <Switch label={t("workbench.devLaunch.mockup")} checked={form.mockup} onChange={(mockup) => set({ mockup })} />
                  <code className={styles.flag}>--mockup</code>
                  <span className={styles.hint}>{t("workbench.devLaunch.mockupHint")}</span>
                </div>
                <div className={styles.row}>
                  <QuestionMarkIcon />
                  <Switch label={t("workbench.devLaunch.grill")} checked={form.grill} disabled={grillHeld !== null} onChange={(grill) => set({ grill })} />
                  <code className={styles.flag}>{GRILL_FLAG}</code>
                  <span className={styles.hint}>{grillHeld ?? t("workbench.devLaunch.grillHint")}</span>
                </div>
              </>
            )}
            <label className={styles.model}>
              <span className={styles.name}>
                <ModelIcon />
                {t("workbench.devLaunch.model")}
              </span>
              <Select
                value={optionOf(modelHeld !== null || form.model === undefined ? defaults.model : form.model)}
                disabled={modelHeld !== null}
                title={modelHeld ?? undefined}
                onChange={(event) => set({ model: launchModelOf(event.target.value) })}
              >
                {presetModelOptions(defaults.claudeCodeModel, defaults.model).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </label>
            {modelHeld !== null && <p className={styles.held}>{modelHeld}</p>}
            <label className={styles.model}>
              <span className={styles.name}>
                <GaugeIcon />
                {t("workbench.devLaunch.effort")}
              </span>
              <Select
                value={effortHeld !== null ? "" : (form.effort ?? "")}
                disabled={effortHeld !== null}
                title={effortHeld ?? undefined}
                onChange={(event) => set({ effort: defaults.efforts.find((e) => e === event.target.value) })}
              >
                <option value="">{t("settings.model.preset", { model: t("settings.effort.claudeCode") })}</option>
                {defaults.efforts.map((effort) => (
                  <option key={effort} value={effort}>
                    {effortLabel(effort, defaults)}
                  </option>
                ))}
              </Select>
            </label>
            {effortHeld !== null && <p className={styles.held}>{effortHeld}</p>}
            {!isOrchestrator && (
              <>
                <div className={styles.row}>
                  <CommitIcon />
                  <Switch
                    label={t("workbench.devLaunch.singleCommit")}
                    checked={defaults.isSingleCommit || form.singleCommit}
                    disabled={defaults.isSingleCommit}
                    onChange={(singleCommit) => set({ singleCommit })}
                  />
                  <code className={styles.flag}>--single-commit</code>
                  <span className={styles.hint}>{t(defaults.isSingleCommit ? "workbench.devLaunch.singleCommitOn" : "workbench.devLaunch.singleCommitOff")}</span>
                </div>
                <div className={styles.row}>
                  <NoBrowserIcon />
                  <Switch label={t("workbench.devLaunch.noBrowser")} checked={form.noBrowser} onChange={(noBrowser) => set({ noBrowser })} />
                  <code className={styles.flag}>--no-browser</code>
                  <span className={styles.hint}>{t("workbench.devLaunch.noBrowserHint")}</span>
                </div>
                {checkoutBranch !== undefined && (
                  <div className={styles.row}>
                    <BranchIcon />
                    <Switch label={t("workbench.devLaunch.checkout", { branch: checkoutBranch })} checked={form.checkout} onChange={(checkout) => set({ checkout })} />
                    {form.checkout && (
                      <p className={styles.checkout} role="note">
                        {t("workbench.devLaunch.checkoutWarning", { branch: checkoutBranch })}
                      </p>
                    )}
                  </div>
                )}
              </>
            )}
            <div className={styles.foot}>
              {isOrchestrator ? (
                <p className={styles.summary}>
                  {t("workbench.devLaunch.orchestratorSummary", { project: orchestrator.project, subject: orchestrator.subject })} <b>{t("workbench.devLaunch.orchestratorRules")}</b>
                  {effortSummary !== null && ` · ${effortSummary}`}
                </p>
              ) : typeof summary === "function" ? (
                <p className={styles.summary}>{[summary(launch, picked), effortSummary].filter((part) => part !== null).join(" · ")}</p>
              ) : (
                <p className={styles.summary}>
                  {summary}
                  {tail.length > 0 && <b> {tail.join(" · ")}</b>}
                  {!isDetailsOnly && form.lane === "agent" && ` · ${t("workbench.devLaunch.agentPicks")}`}
                </p>
              )}
              <div className={styles.buttons}>
                <Button
                  variant="quiet"
                  size="sm"
                  onClick={() => {
                    setForm(EMPTY_DEV_LAUNCH);
                    setPickedTest(undefined);
                  }}
                >
                  {t("workbench.devLaunch.reset")}
                </Button>
                <span className={styles.grow} />
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setOpen(false);
                    if (isOrchestrator) onLaunch(launch, picked, "orchestrator", testSent);
                    else onLaunch(launch, picked, undefined, testSent);
                  }}
                >
                  {isOrchestrator ? t("workbench.devLaunch.orchestratorLaunch") : picked !== undefined && place?.choice ? place.choice.launchLabels[picked] : label}
                </Button>
              </div>
            </div>
          </div>
        )}
      </Dropdown>
    </span>
  );
}
