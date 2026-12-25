import { generateVAPIDKeys } from "web-push";
import { devAgentIdsOf } from "../sessions/sessions.devagents.js";
import { isLive, isReviewPending, type Session, type SessionState, type SessionsResponse } from "../sessions/sessions.schema.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { statusCodeOf, type Pusher, type VapidKeys } from "./push.pusher.js";
import type { Clock } from "../../shared/clock.js";
import type { NewNotification, NotificationRepository, NotificationRow, PushDeviceRepository } from "./push.repository.js";
import { notifyChoiceSchema, type Notification, type NotifyChoice, type PushDevice } from "./push.schema.js";

const VAPID_KEYS = "vapidKeys";
const NOTIFY_CHOICE = "notifyChoice";
// app FR-36: « Review attendue » added once to a choice saved before it.
const REVIEW_ADDED = "notifyReviewAdded";

// `session` BR-02, `dev-agent` BR-09: an agent Selo Ops stopped reads « En pause », its open session whose turn ended
// « En attente », a research whose proposals it asks the person (`session` BR-61, read or not: the raising stays as it was)
// « Proposition à valider » (`researcher` BR-05), a « Job done » whose review waits « Review attendue » (`session` BR-93),
// as web's `stateOf`; the raw state stays for the rules that act on it.
// shortcut: a guided review whose turn ends and the next one within one tick read « Attend ta réponse » both: no second push.
type ShownState = SessionState | "paused" | "waiting" | "to-validate" | "awaiting-review";
// A guided review counts as « Attend ta réponse » (`session` BR-97).
const shownStateOf = (s: Session): ShownState =>
  s.attention?.kind === "proposals" ? "to-validate" : isReviewPending(s) ? "awaiting-review" : s.guidedReview?.isWaiting === true ? "awaiting-answer" : agentOwnStateOf(s);
const agentOwnStateOf = (s: Session): ShownState => {
  if (!s.isBugMonitor && !s.isDevAgent) return s.state;
  if (s.isStopped) return "paused";
  return s.state === "turn-ended" && !s.isClosed && !s.isArchived ? "waiting" : s.state;
};

// The app's own labels (web's fr.json), for the notification the API writes.
const STATE_LABELS: Record<ShownState, string> = {
  "awaiting-answer": "Attend ta réponse",
  "awaiting-permission": "Attend ta permission",
  "awaiting-commit": "Commit à valider",
  "start-blocked": "Bloquée au démarrage",
  stopped: "Arrêtée",
  working: "En cours",
  starting: "Démarrage…",
  "turn-ended": "Tour terminé",
  "job-done": "Terminé",
  "awaiting-review": "Review attendue",
  paused: "En pause",
  waiting: "En attente",
  "to-validate": "Proposition à valider",
};
// app FR-07: a flagged session with its switch on notifies at the end of a turn or of its job, a dev agent's turn end
// read « En attente »; an agent's « En pause » and « En attente » are no state the bell checks.
const FLAG_STATES: ReadonlySet<ShownState> = new Set(["turn-ended", "waiting", "job-done", "awaiting-review"]);
// `session` BR-61: the states of a notification that ask for the person.
const ATTENTION_STATES: readonly ShownState[] = ["awaiting-answer", "awaiting-permission", "awaiting-commit", "to-validate"];
// A push payload holds about 4 KB: a longer request is cut, short enough in characters for 4-byte ones too.
const BODY_MAX = 500;
// The push service says the device is gone: it is unregistered (app FR-15).
const GONE = new Set([404, 410]);

// app FR-36: while never saved, « Review attendue » alone is checked.
const EMPTY: NotifyChoice = { states: ["awaiting-review"], flagged: [], notify: [], projects: {} };
const unique = <T>(values: T[]) => [...new Set(values)];

// A switch holds only for a flagged session or a dev agent (`alwaysPinned`).
function normalize({ states, flagged, notify, projects = {} }: NotifyChoice, alwaysPinned: ReadonlySet<string>): NotifyChoice {
  const flaggedIds = unique(flagged);
  return {
    states: unique(states),
    flagged: flaggedIds,
    notify: unique(notify).filter((id) => flaggedIds.includes(id) || alwaysPinned.has(id)),
    projects: Object.fromEntries(Object.entries(projects).map(([id, p]) => [id, { mode: p.mode, states: unique(p.states) }])),
  };
}

// app FR-36: the states a session of this project notifies: its own choice, else « Par défaut ».
function statesOf(choice: NotifyChoice, projectId: string): readonly string[] {
  const own = choice.projects?.[projectId];
  if (own === undefined) return choice.states;
  return own.mode === "none" ? [] : own.states;
}

const toNotification = (row: NotificationRow): Notification => ({
  id: row.id,
  sessionId: row.sessionId,
  projectId: row.projectId,
  projectName: row.projectName,
  state: row.state as Notification["state"],
  title: row.title,
  createdAt: row.createdAt.toISOString(),
  isRead: row.readAt !== null,
});

const isVapidKeys = (value: unknown): value is VapidKeys =>
  typeof value === "object" && value !== null && typeof (value as VapidKeys).publicKey === "string" && typeof (value as VapidKeys).privateKey === "string";

// `session` BR-41, app FR-35: an orchestrator's child's « Job done » reads its end in place of its request: its recap's first
// line, its last commit and « en file de merge » once its work waits for its landing (« en file de test » for its test, `project` BR-56); null without a recap. Same rule as
// web's `endingText` parts (sessions-live FR-178): kept here since the notification stores its text; change both together.
export function endingOf(s: Pick<Session, "state" | "recap" | "commits" | "landingEntry">): string | null {
  const recap = s.recap?.split("\n")[0]?.trim();
  if (s.state !== "job-done" || !recap) return null;
  const commit = s.commits.at(-1);
  const parts = [recap, ...(commit === undefined ? [] : [`${commit.sha.slice(0, 8)} ${commit.subject}`]), ...(s.landingEntry?.status === "ready" ? [s.landingEntry.isAwaitingTest ? "en file de test" : "en file de merge"] : [])];
  const text = parts.join(" · ");
  return text.length > BODY_MAX ? `${text.slice(0, BODY_MAX)}…` : text;
}

// app FR-05: its state and its project, with its title (`session` BR-75); `tag` gives one notification per session on a device.
const payloadOf = (n: NewNotification) =>
  JSON.stringify({
    title: `${STATE_LABELS[n.state as ShownState]} · ${n.projectName}`,
    body: n.title,
    tag: n.sessionId,
    url: `/?session=${encodeURIComponent(n.sessionId)}`,
  });

// `session` BR-70: a reply stops and resumes the session, its new run not shown yet.
const isResuming = (s: Session) => s.state === "working" && s.replyBlock === "replied";

export function createPushService({
  appSettings,
  devices,
  notifications,
  pusher,
  reminders,
  clock,
}: {
  appSettings: Pick<AppSettingsRepository, "read" | "write" | "writeOnce">;
  devices: PushDeviceRepository;
  notifications: NotificationRepository;
  pusher: Pusher;
  // app FR-41: true the first time a key is reminded.
  reminders?: { remind(key: string): Promise<boolean> };
  clock: Clock;
}) {
  // Generated on first need, then kept: every registration was made with this public key.
  const keys = async (): Promise<VapidKeys> => {
    const stored = await appSettings.read(VAPID_KEYS);
    if (isVapidKeys(stored)) return stored;
    await appSettings.writeOnce(VAPID_KEYS, generateVAPIDKeys());
    return (await appSettings.read(VAPID_KEYS)) as VapidKeys;
  };
  // app FR-36: « Review attendue » checked by default, in a choice saved before it too: added once to « Par défaut » and to
  // each « Personnalisé » project, then the person's own saves decide.
  const readChoice = async (): Promise<NotifyChoice> => {
    const parsed = notifyChoiceSchema.safeParse(await appSettings.read(NOTIFY_CHOICE));
    if (!parsed.success) return EMPTY;
    if ((await appSettings.read(REVIEW_ADDED)) === true) return parsed.data;
    const withReview = (states: NotifyChoice["states"]) => unique([...states, "awaiting-review" as const]);
    const added: NotifyChoice = {
      ...parsed.data,
      states: withReview(parsed.data.states),
      ...(parsed.data.projects === undefined ? {} : { projects: Object.fromEntries(Object.entries(parsed.data.projects).map(([id, p]) => [id, p.mode === "custom" ? { ...p, states: withReview(p.states) } : p])) }),
    };
    await appSettings.write(NOTIFY_CHOICE, added);
    await appSettings.write(REVIEW_ADDED, true);
    return added;
  };
  const send = async (device: PushDevice, payload: string, vapid: VapidKeys) => {
    try {
      await pusher.send(device, payload, vapid);
    } catch (error) {
      if (GONE.has(statusCodeOf(error) ?? 0)) await devices.remove(device.endpoint);
      else console.error(`push to ${new URL(device.endpoint).host} failed:`, error instanceof Error ? error.message : error);
    }
  };

  // app FR-35: recorded whether a device gets it or not; a failed write never costs the push.
  const deliver = async (rows: NewNotification[]) => {
    await notifications.add(rows).catch((error: unknown) => console.error("notifications not recorded:", error instanceof Error ? error.message : error));
    const targets = await devices.list();
    if (targets.length === 0) return;
    const vapid = await keys();
    await Promise.allSettled(rows.flatMap((n) => targets.map((device) => send(device, payloadOf(n), vapid))));
  };
  // app FR-41: a review whose entry is held while another « Prêt » entry of its project waits raises one more notification,
  // once per run, centre and push only, where its project's choice checks « Review attendue ».
  // shortcut: the other entries are those of the listed sessions; an entry no session lists is not seen, read the
  // project's entries if one ever waits unseen.
  // `wasWaiting`: its review already waited at the watch's previous read, so that it never doubles the review's own notification.
  // app FR-41: an entry held under a commit first seen held (`project` BR-20: registered again under a new commit) while
  // its session's own review does not wait (that one notifies by its state) notifies « Review attendue » once per commit,
  // keyed `{session}@{sha}` in the reminders, so that a read with no entry (« landing ») or a restart never loses it; the
  // commit of a review waiting is recorded silently. `seen`: the keys already settled by this watch, read no more.
  const remindOf = async (list: SessionsResponse, wasWaiting: (id: string) => boolean, seen: Set<string>) => {
    if (reminders === undefined) return;
    try {
      const waiting = new Set(list.sessions.filter((o) => !o.isArchived && o.landingEntry?.status === "ready" && !o.landingEntry.isHeld && !o.landingEntry.isInGuidedReview).map((o) => o.projectId));
      const due: { s: Session; key: string }[] = [];
      for (const s of list.sessions) {
        if (s.isArchived || s.landingEntry?.isHeld !== true) continue;
        const shaKey = `${s.id}@${s.landingEntry.sha}`;
        const isPending = isReviewPending(s);
        if (!seen.has(shaKey)) {
          seen.add(shaKey);
          if (isPending) await reminders.remind(shaKey);
          else due.push({ s, key: shaKey });
        }
        if (isPending && wasWaiting(s.id) && waiting.has(s.projectId)) due.push({ s, key: `${s.id}:${s.runId}` });
      }
      if (due.length === 0) return;
      const choice = await readChoice();
      const rows: NewNotification[] = [];
      for (const { s, key } of due.filter((d) => statesOf(choice, d.s.projectId).includes("awaiting-review"))) {
        if (!(await reminders.remind(key))) continue;
        rows.push({ sessionId: s.id, projectId: s.projectId, projectName: list.projects.find((p) => p.id === s.projectId)?.name ?? s.projectId, state: "awaiting-review", title: s.title, createdAt: clock.now() });
      }
      if (rows.length > 0) await deliver(rows);
    } catch (error) {
      console.error("review reminder failed:", error instanceof Error ? error.message : error);
    }
  };

  return {
    publicKey: async () => ({ publicKey: (await keys()).publicKey }),
    register: (device: PushDevice) => devices.save(device),
    readChoice,
    // app FR-35: the centre's list and its read state, the same on every device.
    listNotifications: async () => ({ notifications: (await notifications.list()).map(toNotification) }),
    // `life` BR-03: a to-do's reminder, recorded in the centre and sent to every device, whatever the notify choice. A
    // failed record throws, so that the caller retries it at its next tick.
    remind: async ({ todoId, title, label }: { todoId: number; title: string; label: string | null }) => {
      const row: NewNotification = { sessionId: String(todoId), projectId: "", projectName: label ?? "", state: "reminder", title, createdAt: clock.now() };
      await notifications.add([row]);
      const targets = await devices.list();
      if (targets.length === 0) return;
      const vapid = await keys();
      const payload = JSON.stringify({ title: label === null ? "Rappel" : `Rappel · ${label}`, body: title, tag: `reminder-${String(todoId)}`, url: `/life/todo?todo=${String(todoId)}` });
      await Promise.allSettled(targets.map((device) => send(device, payload, vapid)));
    },
    markRead: (id: number) => notifications.markRead(id, clock.now()),
    markAllRead: () => notifications.markAllRead(clock.now()),
    // sessions-live FR-42: a dev agent, always pinned, keeps its switch with no stored pin (`dev-agent` BR-01).
    // app FR-36: a save with no projects (an interface built before them) keeps the stored ones.
    saveChoice: async (choice: NotifyChoice) => {
      const projects = choice.projects ?? (await readChoice()).projects;
      const next = normalize({ ...choice, projects }, await devAgentIdsOf(appSettings));
      await appSettings.write(NOTIFY_CHOICE, next);
      await appSettings.write(REVIEW_ADDED, true);
      return next;
    },
    // `dev-agent` BR-05: a dev agent's successor keeps its switch.
    moveNotify: async (from: string, to: string) => {
      const choice = await readChoice();
      if (choice.notify.includes(from)) await appSettings.write(NOTIFY_CHOICE, { ...choice, notify: unique(choice.notify.map((id) => (id === from ? to : id))) });
    },
    // app FR-15: a watch remembers the last state of every open session; its first tick is a baseline, then a session
    // notifies only when its state differs from the previous read, so it never raises twice for the same state. The tick
    // gives the sessions whose state changed (none at the baseline), for the orchestrators' events (`session` BR-42).
    watch() {
      let previous: Map<string, SessionState> | null = null;
      // The state each session shows, so that « Proposition à valider » raises once, whatever its raw state does.
      let previousShown = new Map<string, ShownState>();
      // app FR-41: the `{session}@{sha}` keys of held entries already settled.
      const seenHeld = new Set<string>();
      // app FR-35, `session` BR-61: each session's state while it asks the person something not marked read, else null.
      let previousAsking: Map<string, ShownState | null> | null = null;
      // `session` BR-70: the run each session being resumed by a reply showed.
      const resumedRuns = new Map<string, string>();
      return {
        async tick(list: SessionsResponse): Promise<Session[]> {
          const raisedIds = new Set<string>();
          try {
            const shownBefore = previousShown;
            const changed = await raiseOf(list, raisedIds);
            await remindOf(list, (id) => shownBefore.get(id) === "awaiting-review", seenHeld);
            return changed;
          } finally {
            // app FR-35, `session` BR-61: once what a session asked is marked read or answered, its notifications of a state
            // that asks for the person read too, all but those of the state it still asks in; from the first tick on, so that
            // a restart catches up, and after raising, so that one raised while its ask is already read reads at once.
            const asking = new Map(list.sessions.map((s): [string, ShownState | null] => [s.id, s.attention !== null && !s.attention.isRead ? shownStateOf(s) : null]));
            const lifted = [...asking].filter(([id, keep]) => previousAsking === null || previousAsking.get(id) !== keep || raisedIds.has(id)).map(([sessionId, keep]) => ({ sessionId, keep }));
            // Merged, never replaced: a session missing from one read keeps its last state.
            previousAsking = new Map([...(previousAsking ?? []), ...asking]);
            await notifications.markReadOf(lifted, ATTENTION_STATES, clock.now()).catch((error: unknown) => console.error("notifications not marked read:", error instanceof Error ? error.message : error));
          }
        },
      };
      async function raiseOf(list: SessionsResponse, raisedIds: Set<string>): Promise<Session[]> {
        // A closed session is followed too: a child that ends its job and its process within a tick is still done.
        // One a reply is resuming keeps its last state (`session` BR-70), so that a failed resume raises nothing again.
        const seen = list.sessions.filter((s) => !s.isArchived && !isResuming(s));
        const before = previous;
        const shownBefore = previousShown;
        // Its new run, over within one tick, still worked since; one the baseline read while it resumed has its state as baseline.
        // shortcut: an answer that goes on in the same run and ends in the same state within one tick raises nothing; compare the run's last write if it bites.
        for (const s of seen) {
          const resumedRun = resumedRuns.get(s.id);
          if (before !== null && resumedRun !== undefined && resumedRun !== s.runId) {
            before.set(s.id, "working");
            shownBefore.set(s.id, "working");
          } else if (before !== null && resumedRun !== undefined && !before.has(s.id)) {
            before.set(s.id, s.state);
            shownBefore.set(s.id, shownStateOf(s));
          }
          resumedRuns.delete(s.id);
        }
        for (const s of list.sessions) if (isResuming(s)) resumedRuns.set(s.id, s.runId);
        // Merged, never replaced: a session missing from one read (a file locked for a moment) keeps its last state.
        previous = new Map([...(before ?? []), ...seen.map((s): [string, SessionState] => [s.id, s.state])]);
        const shownOf = new Map(seen.map((s): [string, ShownState] => [s.id, shownStateOf(s)]));
        previousShown = new Map([...shownBefore, ...shownOf]);
        if (before === null) return [];
        const changed = seen.filter((s) => before.get(s.id) !== s.state);
        // A research done is closed, its proposal still waiting on the person.
        const raisable = seen.filter((s) => shownBefore.get(s.id) !== shownOf.get(s.id) && (isLive(s) || shownOf.get(s.id) === "to-validate"));
        if (raisable.length === 0) return changed;
        // A push that fails never costs the tick's changes.
        try {
          const choice = await readChoice();
          const raised = raisable.filter(
            // sessions-live FR-42: the bug monitor has no « Me notifier », a switch stored before included.
            (s) => {
              const state = shownOf.get(s.id) ?? s.state;
              return statesOf(choice, s.projectId).includes(state) || (choice.notify.includes(s.id) && !s.isBugMonitor && FLAG_STATES.has(state));
            },
          );
          if (raised.length === 0) return changed;
          for (const s of raised) raisedIds.add(s.id);
          const projectNames = new Map(list.projects.map((p) => [p.id, p.name]));
          const orchestratorIds = new Set(list.sessions.filter((o) => o.isOrchestrator || o.isDevAgent).map((o) => o.id));
          const createdAt = clock.now();
          const rows = raised.map((s): NewNotification => ({
            sessionId: s.id,
            projectId: s.projectId,
            projectName: projectNames.get(s.projectId) ?? s.projectId,
            state: shownOf.get(s.id) ?? s.state,
            title: (s.parentId !== null && orchestratorIds.has(s.parentId) ? endingOf(s) : null) ?? s.title,
            createdAt,
          }));
          await deliver(rows);
        } catch (error) {
          console.error("push failed:", error instanceof Error ? error.message : error);
        }
        return changed;
      }
    },
  };
}

export type PushService = ReturnType<typeof createPushService>;
