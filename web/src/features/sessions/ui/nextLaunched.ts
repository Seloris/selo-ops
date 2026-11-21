import { t } from "../../../shared/lib/i18n/index.ts";
import type { Session } from "../data/sessionView.ts";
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
    const byCommand = new Map(s.nextLaunches.map((l) => [l.command, l]));
    for (const { command, place, launchedAt } of own) {
      const listed = byCommand.get(command);
      if (!listed || Date.parse(launchedAt) > Date.parse(listed.launchedAt)) byCommand.set(command, { command, place, launchedAt });
    }
    const isReplied = own.some((l) => l.place === "here");
    // `session` BR-54: the first reason holds, so an earlier one stays.
    return { ...s, nextLaunches: [...byCommand.values()], canReply: s.canReply && !isReplied, replyBlock: isReplied && s.replyBlock === null ? "replied" : s.replyBlock };
  });
}

// sessions-live FR-89: the launch of one command of « Action suivante » from the session's current run, if any.
// The API keeps the command trimmed, as it launched it.
export const launchedNextOf = (s: Pick<Session, "nextLaunches">, command: string): NextLaunch | null => s.nextLaunches.find((l) => l.command === command.trim()) ?? null;

const placeText = (launch: NextLaunch) => t(launch.place === "here" ? "sessions.launched.here" : "sessions.launched.new");

// The mark's title: « Lancée dans cette session il y a 2 min ».
export const launchedTitle = (launch: NextLaunch, now: number) => t("sessions.launched.title", { place: placeText(launch), age: age(now - Date.parse(launch.launchedAt)) });

// The question before launching it again: nothing launches until « Lancer quand même ».
export const relaunchConfirmOf = (launch: NextLaunch, now: number): Confirm => ({
  title: t("sessions.relaunchConfirm.title"),
  message: t("sessions.relaunchConfirm.message", { place: placeText(launch), age: age(now - Date.parse(launch.launchedAt)) }),
  confirmLabel: t("sessions.relaunchConfirm.confirm"),
});
