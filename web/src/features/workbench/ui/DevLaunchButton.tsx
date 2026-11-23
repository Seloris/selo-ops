import { useState, type ReactNode } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Dropdown, DropdownNote } from "../../../shared/ui/Dropdown.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { Select } from "../../../shared/ui/Select.tsx";
import { Switch } from "../../../shared/ui/Switch.tsx";
import { launchModelOf, modelLabel, optionOf, presetModelOptions } from "../../settings/ui/launchModels.ts";
import { devLaunchFlags, devLaunchOf, EMPTY_DEV_LAUNCH, type DevLane, type DevLaunch, type DevLaunchDefaults, type DevLaunchForm } from "./devLaunch.ts";
import styles from "./DevLaunchButton.module.css";

// `workbench` FR-53: a dev launch button made double: its main part launches with the defaults (`launch` undefined), its
// chevron opens the launch settings of this launch only, reset at each opening. `isDetailsOnly`: Modèle, single commit
// and no browser alone (the launcher's « Lancer… », FR-37, whose line holds the lane). `isBlocked`: focusable, its reason
// read (`bugs` FR-11), the menu shut; `disabled`: both parts disabled.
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
  // What goes, as the menu's grey line starts it: « Confié à l'agent dev : « #47 … » ».
  summary: string;
  isDetailsOnly?: boolean;
  onLaunch(launch: DevLaunch | undefined): void;
}) {
  const [isOpen, setOpen] = useState(false);
  const [form, setForm] = useState<DevLaunchForm>(EMPTY_DEV_LAUNCH);
  const set = (change: Partial<DevLaunchForm>) => setForm((f) => ({ ...f, ...change }));
  const isShut = disabled || isBlocked || defaults === undefined;
  const toggle = () => {
    if (!isOpen) setForm(EMPTY_DEV_LAUNCH);
    setOpen(!isOpen);
  };
  const launch = defaults && devLaunchOf(form, defaults);
  // The options as pilot reads them, then the model.
  const tail = [devLaunchFlags(launch).join(" "), ...(launch?.model === undefined || defaults === undefined ? [] : [modelLabel(launch.model, defaults.claudeCodeModel)])].filter((part) => part !== "");
  const lanes: { value: DevLane; label: string; disabled?: boolean; title?: string }[] = [
    { value: "agent", label: t("workbench.devLaunch.lane.agent") },
    { value: "fastlane", label: t("workbench.devLaunch.lane.fastlane") },
    { value: "blueprint", label: t("workbench.devLaunch.lane.blueprint"), ...(defaults?.isFastlaneForced ? { disabled: true, title: t("workbench.devLaunch.lane.forced") } : {}) },
  ];
  return (
    <span className={styles.split}>
      <Button
        variant={variant}
        size={size}
        disabled={disabled}
        aria-disabled={isBlocked || undefined}
        title={title}
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        onClick={() => {
          if (!isBlocked) onLaunch(undefined);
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
            <DropdownNote>{t("workbench.devLaunch.note")}</DropdownNote>
            {!isDetailsOnly && (
              <>
                <div className={styles.group}>
                  <span className={styles.name}>
                    {t("workbench.devLaunch.lane")}
                    {form.lane !== "agent" && <code className={styles.flag}>--{form.lane}</code>}
                  </span>
                  <Segmented label={t("workbench.devLaunch.lane")} options={lanes} value={form.lane} onChange={(lane) => set({ lane })} />
                </div>
                <div className={styles.row}>
                  <Switch label={t("workbench.devLaunch.mockup")} checked={form.mockup} onChange={(mockup) => set({ mockup })} />
                  <code className={styles.flag}>--mockup</code>
                  <span className={styles.hint}>{t("workbench.devLaunch.mockupHint")}</span>
                </div>
              </>
            )}
            <label className={styles.model}>
              <span className={styles.name}>{t("workbench.devLaunch.model")}</span>
              <Select value={optionOf(form.model === undefined ? defaults.model : form.model)} onChange={(event) => set({ model: launchModelOf(event.target.value) })}>
                {presetModelOptions(defaults.claudeCodeModel, defaults.model).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </label>
            <div className={styles.row}>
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
              <Switch label={t("workbench.devLaunch.noBrowser")} checked={form.noBrowser} onChange={(noBrowser) => set({ noBrowser })} />
              <code className={styles.flag}>--no-browser</code>
              <span className={styles.hint}>{t("workbench.devLaunch.noBrowserHint")}</span>
            </div>
            <div className={styles.foot}>
              <p className={styles.summary}>
                {summary}
                {tail.length > 0 && <b> {tail.join(" · ")}</b>}
                {!isDetailsOnly && form.lane === "agent" && ` · ${t("workbench.devLaunch.agentPicks")}`}
              </p>
              <div className={styles.buttons}>
                <Button variant="quiet" size="sm" onClick={() => setForm(EMPTY_DEV_LAUNCH)}>
                  {t("workbench.devLaunch.reset")}
                </Button>
                <span className={styles.grow} />
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setOpen(false);
                    onLaunch(launch);
                  }}
                >
                  {label}
                </Button>
              </div>
            </div>
          </div>
        )}
      </Dropdown>
    </span>
  );
}
