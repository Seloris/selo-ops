import { useEffect, useRef, useState, type ReactNode } from "react";
import { copyText } from "../../../shared/lib/clipboard.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Dropdown, DropdownItem, DropdownNote, DropdownSeparator } from "../../../shared/ui/Dropdown.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { ChatIcon, CheckIcon, CopyIcon, PlusIcon, PromptIcon, RobotIcon, TerminalIcon, TreeIcon } from "../../../shared/ui/icons.tsx";
import type { Session } from "../data/sessionView.ts";
import { DevLaunchButton } from "../../workbench/ui/DevLaunchButton.tsx";
import type { DevLaunch, DevLaunchDefaults } from "../../workbench/ui/devLaunch.ts";
import type { LaunchPlace } from "./launchChoice.ts";
import { isGrillable, launchedNextOf, launchedTitle, nextWithOptions, type NextLaunch } from "./nextLaunched.ts";
import { nextCommand } from "./sessionText.ts";
import styles from "./NextAction.module.css";

// sessions-live FR-21: the row's « Action suivante » button copies the command as soon as the pointer rests on it;
// its card shows the command and whether it is copied; a click copies it, or launches it where FR-66 launches by
// default when `onStart` is given. A row without one keeps the slot, so the columns stay aligned.
// sessions-live FR-89: launched already from the current run, a small check on the button, its label saying so.
export function NextButton({ session, onCopy, onStart }: { session: Session; onCopy: (session: Session) => void; onStart?: (session: Session) => void }) {
  const [isCopied, setIsCopied] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const command = nextCommand(session);
  if (!command) return <span className={styles.slot} aria-hidden="true" />;
  const icon = isCopied ? <CheckIcon /> : <PromptIcon />;
  const launched = launchedNextOf(session, command);
  return (
    <span className={`${styles.slot} ${isCopied ? styles.copied : ""}`}>
      <IconButton
        label={t(launched ? "sessions.launched.rowLabel" : "sessions.actions.next")}
        tooltip={
          <span className={styles.tip}>
            <span className={styles.tipTitle}>
              {icon}
              {isCopied ? t("sessions.toast.nextCopied") : t("sessions.actions.next")}
            </span>
            <code className={styles.command}>{command}</code>
          </span>
        }
        onMouseEnter={(e) => {
          const button = e.currentTarget;
          // The pointer must rest a moment: sliding down the list does not copy every row it crosses.
          timer.current = window.setTimeout(() => {
            void copyText(command).then((isDone) => setIsCopied(isDone && button.matches(":hover")));
          }, 300);
        }}
        onMouseLeave={() => {
          window.clearTimeout(timer.current);
          setIsCopied(false);
        }}
        onClick={() => (onStart ?? onCopy)(session)}
      >
        {icon}
        {launched && (
          <span className={styles.launchedCheck} aria-hidden="true">
            <CheckIcon />
          </span>
        )}
      </IconButton>
    </span>
  );
}

// sessions-live FR-89: the grey « Déjà lancée » mark beside a command launched from the current run, where and when in
// its title.
export function LaunchedMark({ launch, now }: { launch: NextLaunch; now: number }) {
  return (
    <span className={styles.launched} title={launchedTitle(launch, now)}>
      <CheckIcon />
      {t("sessions.launched.mark")}
    </span>
  );
}

// sessions-live FR-21, FR-66: « Lancer » beside « Copier » on a card's « Action suivante »: the default choice.
export function StartNextButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" onClick={onClick}>
      <TerminalIcon />
      {t("sessions.actions.start")}
    </Button>
  );
}

// sessions-live FR-66, FR-183: each place's icon and the main part's label.
const PLACE_ICONS: Record<LaunchPlace, ReactNode> = { here: <ChatIcon />, new: <PlusIcon />, devAgent: <RobotIcon />, orchestrator: <TreeIcon /> };
const launchLabel = (place: LaunchPlace) => t(`sessions.launch.${place}`);
const placeItem = (place: LaunchPlace) => t(`sessions.launch.${place}Item`);

// sessions-live FR-66: the two-part launch button of a command in the detail: its main part launches the default choice
// at once, its chevron opens « Où lancer ? ». `folder`: where a new session starts, as the menu says it.
export function LaunchButton({
  choice,
  folder,
  isPending,
  onLaunch,
  onCopy,
}: {
  choice: { place: LaunchPlace; hereReason: string | null };
  folder: string;
  isPending: boolean;
  onLaunch: (place: LaunchPlace) => void;
  onCopy: () => void;
}) {
  const [isOpen, setOpen] = useState(false);
  const pick = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  const defaultTag = (place: LaunchPlace) => (choice.place === place ? t("sessions.launch.default") : undefined);
  const mark = (place: LaunchPlace, icon: ReactNode) => (choice.place === place ? <CheckIcon /> : icon);
  return (
    <span className={styles.split}>
      <Button size="sm" disabled={isPending} onClick={() => onLaunch(choice.place)}>
        {PLACE_ICONS[choice.place]}
        {launchLabel(choice.place)}
      </Button>
      <Dropdown
        trigger={null}
        triggerLabel={t("sessions.launch.choose")}
        isFloating
        size="sm"
        align="end"
        isOpen={isOpen && !isPending}
        onToggle={() => setOpen((open) => !open)}
        onClose={() => setOpen(false)}
        closeLabel={t("sessions.launch.close")}
        panelLabel={t("sessions.launch.menu")}
      >
        <DropdownNote>{t("sessions.launch.menu")}</DropdownNote>
        <DropdownItem
          icon={mark("here", <ChatIcon />)}
          label={t("sessions.launch.hereItem")}
          tag={defaultTag("here")}
          hint={choice.hereReason ?? t("sessions.launch.hereHint")}
          disabled={choice.hereReason !== null}
          onSelect={pick(() => onLaunch("here"))}
        />
        <DropdownItem icon={mark("new", <PlusIcon />)} label={t("sessions.launch.newItem")} tag={defaultTag("new")} hint={folder} onSelect={pick(() => onLaunch("new"))} />
        {(["devAgent", "orchestrator"] as const).map((place) => (
          <DropdownItem key={place} icon={mark(place, PLACE_ICONS[place])} label={placeItem(place)} tag={defaultTag(place)} hint={t(`sessions.launch.${place}Hint`)} onSelect={pick(() => onLaunch(place))} />
        ))}
        <DropdownSeparator />
        <DropdownItem icon={<CopyIcon />} label={t("sessions.launch.copy")} onSelect={pick(onCopy)} />
      </Dropdown>
    </span>
  );
}

// sessions-live FR-149: the launch button of an « Action suivante » that runs a dev, its menu holding « Modèle », a
// single commit, no browser and the grill: in the detail (`folder` given) FR-66's two places at its top, the default chosen; on a
// card « Lancer », launched where FR-66 launches by default; FR-183's two targets after FR-66's places. Its grey line: the command as it goes, and where.
export function DevNextButton({
  command,
  choice,
  folder,
  defaults,
  isPending,
  onLaunch,
}: {
  command: string;
  choice: { place: LaunchPlace; hereReason: string | null };
  folder?: string;
  defaults: DevLaunchDefaults | undefined;
  isPending: boolean;
  onLaunch: (place: LaunchPlace, launch: DevLaunch | undefined) => void;
}) {
  const isDetail = folder !== undefined;
  return (
    <DevLaunchButton
      label={isDetail ? launchLabel(choice.place) : t("sessions.actions.start")}
      icon={isDetail ? PLACE_ICONS[choice.place] : <TerminalIcon />}
      disabled={isPending}
      defaults={defaults}
      isDetailsOnly
      grillHeld={isGrillable(command) ? null : t("workbench.devLaunch.grillHeld")}
      place={{
        initial: choice.place,
        ...(isDetail
          ? {
              choice: {
                hereReason: choice.hereReason,
                items: {
                  here: { label: placeItem("here"), hint: t("sessions.launch.hereHint") },
                  new: { label: placeItem("new"), hint: folder },
                  devAgent: { label: placeItem("devAgent"), hint: t("sessions.launch.devAgentHint") },
                  orchestrator: { label: placeItem("orchestrator"), hint: t("sessions.launch.orchestratorHint") },
                },
                launchLabels: { here: launchLabel("here"), new: launchLabel("new"), devAgent: launchLabel("devAgent"), orchestrator: launchLabel("orchestrator") },
              },
            }
          : {}),
      }}
      summary={(launch, place) => `${nextWithOptions(command, launch)} · ${placeItem(place ?? choice.place)}`}
      onLaunch={(launch, place) => onLaunch(place ?? choice.place, launch)}
    />
  );
}
