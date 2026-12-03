import { t } from "../../../shared/lib/i18n/index.ts";
import type { Session } from "../data/sessionView.ts";
import { devLaunchFlags, GRILL_FLAG, type DevLaunch } from "../../workbench/ui/devLaunch.ts";
import { age, type Confirm } from "./sessionText.ts";

export type NextLaunch = Session["nextLaunches"][number];
// A launch done on this page, kept until the list carries it: the list refreshes every 5 s (sessions-live FR-89).
export type LocalNextLaunch = NextLaunch & { sessionId: string; runId: string };

// The page's own launches merged into the list's, on the run they were made from: the latest launch of a command wins.
// A reply already sent to the run turns the default to a new session at once, as the API's `canReply` and `replyBlock` will.
// shortcut: local launches are never pruned; a run's are ignored once it changes, and the page holds a few a day.
export function withLocalNextLaunches(sessions: Session[], local: readonly LocalNextLaunch[]): Session[] {
  if (local.length === 0) return sessions;
  return sessions.map((s) => {
    const own = local.filter((l) => l.sessionId === s.id && l.runId === s.runId);
    if (own.length === 0) return s;
    // FR-149: keyed on the command, the options it was launched with aside.
    const byCommand = new Map(s.nextLaunches.map((l) => [optionsAside(l.command), l]));
    for (const { command, place, launchedAt } of own) {
      const listed = byCommand.get(optionsAside(command));
      if (!listed || Date.parse(launchedAt) > Date.parse(listed.launchedAt)) byCommand.set(optionsAside(command), { command, place, launchedAt });
    }
    const isReplied = own.some((l) => l.place === "here");
    // `session` BR-54: the first reason holds, so an earlier one stays.
    return { ...s, nextLaunches: [...byCommand.values()], canReply: s.canReply && !isReplied, replyBlock: isReplied && s.replyBlock === null ? "replied" : s.replyBlock };
  });
}

// sessions-live FR-149: an « Action suivante » that runs a dev, and the options its launch button adds to it.
const DEV_COMMAND = /^\/selo-flow:(pilot|fastlane|build)(\s|$)/;
export const isDevCommand = (command: string) => DEV_COMMAND.test(command.trim());
const ADDED = new Set(["--single-commit", "--no-browser"]);

// « Me griller avant »: pilot alone grills, and only on a request (a blueprint's decisions are written); on a fastlane or a
// build, `--questions business` asks nothing first and turns on the autonomous mode pilot alone drives.
export const isGrillable = (command: string) => /^\/selo-flow:pilot\s+(?!\.planning\/blueprints\/)\S/.test(command.trim());

// The command's `--questions {v}` (or `--autonomous`, either also as `— `), only among the options it ends with: never in
// its request.
const QUESTIONS = / (?:--|— )(?:questions (?:none|unforeseen|business|all)|autonomous)(?=(?: (?:--|— )\S+(?: (?!--|—)\S+)?)*$)/g;
const questionsAside = (command: string) => command.trim().split(/\s+/).join(" ").replace(QUESTIONS, "");

// The options chosen in pilot's order, before its `--worktree` (at its end without one), those it holds already not repeated;
// `--questions business` last, in place of the value it holds.
export function nextWithOptions(command: string, launch: DevLaunch | undefined): string {
  const isGrilled = launch?.grill === true && isGrillable(command);
  const words = (isGrilled ? questionsAside(command) : command.trim()).split(/\s+/);
  const added = devLaunchFlags(launch).filter((flag) => flag !== GRILL_FLAG && !words.includes(flag));
  if (added.length === 0 && !isGrilled) return command.trim();
  const at = words.indexOf("--worktree");
  words.splice(at === -1 ? words.length : at, 0, ...added);
  return [...words, ...(isGrilled ? [GRILL_FLAG] : [])].join(" ");
}

// FR-149: launched with options, it stays the same command.
const optionsAside = (command: string) => questionsAside(command).split(" ").filter((word) => !ADDED.has(word)).join(" ");

// sessions-live FR-89: the launch of one command of « Action suivante » from the session's current run, if any.
// The API keeps the command trimmed, as it launched it, with the options FR-149 added.
export const launchedNextOf = (s: Pick<Session, "nextLaunches">, command: string): NextLaunch | null => s.nextLaunches.find((l) => optionsAside(l.command) === optionsAside(command)) ?? null;

const placeText = (launch: NextLaunch) => t(launch.place === "here" ? "sessions.launched.here" : "sessions.launched.new");

// The mark's title: « Lancée dans cette session il y a 2 min ».
export const launchedTitle = (launch: NextLaunch, now: number) => t("sessions.launched.title", { place: placeText(launch), age: age(now - Date.parse(launch.launchedAt)) });

// The question before launching it again: nothing launches until « Lancer quand même ».
export const relaunchConfirmOf = (launch: NextLaunch, now: number): Confirm => ({
  title: t("sessions.relaunchConfirm.title"),
  message: t("sessions.relaunchConfirm.message", { place: placeText(launch), age: age(now - Date.parse(launch.launchedAt)) }),
  confirmLabel: t("sessions.relaunchConfirm.confirm"),
});
