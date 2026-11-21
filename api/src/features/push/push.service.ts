import { generateVAPIDKeys } from "web-push";
import { devAgentIdsOf } from "../sessions/sessions.devagents.js";
import type { Session, SessionState, SessionsResponse } from "../sessions/sessions.schema.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { statusCodeOf, type Pusher, type VapidKeys } from "./push.pusher.js";
import type { PushDeviceRepository } from "./push.repository.js";
import { notifyChoiceSchema, type NotifyChoice, type PushDevice } from "./push.schema.js";

const VAPID_KEYS = "vapidKeys";
const NOTIFY_CHOICE = "notifyChoice";

// `session` BR-02, `dev-agent` BR-09: an agent Selo Ops stopped reads « En pause » (the researcher and the qa-tester
// « En veille », `researcher` BR-02), its open session whose turn ended « En attente », a researcher whose proposal waits
// « Proposition à valider » (`researcher` BR-05), as web's `stateOf`; the raw state stays for the rules that act on it.
type ShownState = SessionState | "paused" | "waiting" | "asleep" | "to-validate";
const shownStateOf = (s: Session, toValidate: ReadonlySet<string>): ShownState => {
  const shown = agentOwnStateOf(s);
  return s.isResearcher && toValidate.has(s.id) && VALIDATABLE.has(shown) ? "to-validate" : shown;
};
// `researcher` BR-05: the states « Proposition à valider » replaces.
const VALIDATABLE = new Set<ShownState>(["asleep", "paused", "waiting"]);
const agentOwnStateOf = (s: Session): ShownState => {
  const isSleeper = s.isResearcher || s.isQaTester;
  if (!s.isBugMonitor && !s.isDevAgent && !isSleeper) return s.state;
  if (s.isStopped) return isSleeper ? "asleep" : "paused";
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
  "job-done": "Job done",
  paused: "En pause",
  waiting: "En attente",
  asleep: "En veille",
  "to-validate": "Proposition à valider",
};
// app FR-07: a flagged session with its switch on notifies at the end of a turn or of its job, a dev agent's turn end
// read « En attente »; an agent's « En pause » and « En attente » are no state the bell checks.
const FLAG_STATES: ReadonlySet<ShownState> = new Set(["turn-ended", "waiting", "job-done"]);
// A push payload holds about 4 KB: a longer request is cut, short enough in characters for 4-byte ones too.
const BODY_MAX = 500;
// The push service says the device is gone: it is unregistered (app FR-15).
const GONE = new Set([404, 410]);

const EMPTY: NotifyChoice = { states: [], flagged: [], notify: [] };
const unique = <T>(values: T[]) => [...new Set(values)];

// A switch holds only for a flagged session or a dev agent (`alwaysPinned`).
function normalize({ states, flagged, notify }: NotifyChoice, alwaysPinned: ReadonlySet<string>): NotifyChoice {
  const flaggedIds = unique(flagged);
  return { states: unique(states), flagged: flaggedIds, notify: unique(notify).filter((id) => flaggedIds.includes(id) || alwaysPinned.has(id)) };
}

const isVapidKeys = (value: unknown): value is VapidKeys =>
  typeof value === "object" && value !== null && typeof (value as VapidKeys).publicKey === "string" && typeof (value as VapidKeys).privateKey === "string";

// `session` BR-53: a landing's command (« Land the worktree {worktree} … ») or launch title (« Land {worktree} »), as web's;
// a release train's (BR-56: « Land the release train {worktree} +{n} … », « Land {worktree} +{n} ») gives « {worktree} +{n} ».
const LANDING_REQUEST = /^Land (?:the worktree (\S+) |the release train (\S+ \+\d+):|(\S+(?: \+\d+)?)$)/;

function requestOf(s: Session): string {
  const match = s.isLanding ? LANDING_REQUEST.exec(s.request) : null;
  const worktree = match?.[1] ?? match?.[2] ?? match?.[3];
  if (worktree !== undefined) return `Merge ${worktree}`.slice(0, BODY_MAX);
  if (!s.request) return s.isRequestImage ? "Image seule, sans texte" : "Demande non lisible dans l’export";
  const text = s.isRequestCut ? `${s.request}…` : s.request;
  return text.length > BODY_MAX ? `${text.slice(0, BODY_MAX)}…` : text;
}

// app FR-05: its state and its project, with its request; `tag` gives one notification per session on a device.
const payloadOf = (s: Session, state: ShownState, projectNames: Map<string, string>) =>
  JSON.stringify({
    title: `${STATE_LABELS[state]} · ${projectNames.get(s.projectId) ?? s.projectId}`,
    body: requestOf(s),
    tag: s.id,
    url: `/?session=${encodeURIComponent(s.id)}`,
  });

export function createPushService({
  appSettings,
  devices,
  pusher,
  keptAgents = () => Promise.resolve(new Set<string>()),
  toValidate = () => Promise.resolve(new Set<string>()),
}: {
  appSettings: Pick<AppSettingsRepository, "read" | "write" | "writeOnce">;
  devices: PushDeviceRepository;
  pusher: Pusher;
  // The researchers and qa-testers, always pinned as a dev agent (sessions-live FR-42).
  keptAgents?: () => Promise<Set<string>>;
  // `researcher` BR-05: the researchers whose proposal waits.
  toValidate?: () => Promise<Set<string>>;
}) {
  // Generated on first need, then kept: every registration was made with this public key.
  const keys = async (): Promise<VapidKeys> => {
    const stored = await appSettings.read(VAPID_KEYS);
    if (isVapidKeys(stored)) return stored;
    await appSettings.writeOnce(VAPID_KEYS, generateVAPIDKeys());
    return (await appSettings.read(VAPID_KEYS)) as VapidKeys;
  };
  const readChoice = async (): Promise<NotifyChoice> => {
    const parsed = notifyChoiceSchema.safeParse(await appSettings.read(NOTIFY_CHOICE));
    return parsed.success ? parsed.data : EMPTY;
  };
  const send = async (device: PushDevice, payload: string, vapid: VapidKeys) => {
    try {
      await pusher.send(device, payload, vapid);
    } catch (error) {
      if (GONE.has(statusCodeOf(error) ?? 0)) await devices.remove(device.endpoint);
      else console.error(`push to ${new URL(device.endpoint).host} failed:`, error instanceof Error ? error.message : error);
    }
  };

  return {
    publicKey: async () => ({ publicKey: (await keys()).publicKey }),
    register: (device: PushDevice) => devices.save(device),
    readChoice,
    // sessions-live FR-42: a dev agent, always pinned, keeps its switch with no stored pin (`dev-agent` BR-01).
    saveChoice: async (choice: NotifyChoice) => {
      const next = normalize(choice, new Set([...(await devAgentIdsOf(appSettings)), ...(await keptAgents())]));
      await appSettings.write(NOTIFY_CHOICE, next);
      return next;
    },
    // `dev-agent` BR-05: a dev agent's successor keeps its switch.
    moveNotify: async (from: string, to: string) => {
      const choice = await readChoice();
      if (choice.notify.includes(from)) await appSettings.write(NOTIFY_CHOICE, { ...choice, notify: unique(choice.notify.map((id) => (id === from ? to : id))) });
    },
    // app FR-15: a watch remembers the last state of every open session; its first tick is a baseline, then a session
    // notifies only when its state differs from the previous read, so it never raises twice for the same state. The tick
    // gives the sessions whose state changed (none at the baseline), for the children done (`session` BR-40).
    watch() {
      let previous: Map<string, SessionState> | null = null;
      // The state each session shows, so that « Proposition à valider » raises once, whatever its raw state does.
      let previousShown = new Map<string, ShownState>();
      return {
        async tick(list: SessionsResponse): Promise<Session[]> {
          // A closed session is followed too: a child that ends its job and its process within a tick is still done.
          const seen = list.sessions.filter((s) => !s.isArchived);
          const before = previous;
          const shownBefore = previousShown;
          // Merged, never replaced: a session missing from one read (a file locked for a moment) keeps its last state.
          previous = new Map([...(before ?? []), ...seen.map((s): [string, SessionState] => [s.id, s.state])]);
          let validating: ReadonlySet<string> = new Set();
          try {
            validating = await toValidate();
          } catch (error) {
            console.error("proposals not read:", error instanceof Error ? error.message : error);
          }
          const shownOf = new Map(seen.map((s): [string, ShownState] => [s.id, shownStateOf(s, validating)]));
          previousShown = new Map([...shownBefore, ...shownOf]);
          if (before === null) return [];
          const changed = seen.filter((s) => before.get(s.id) !== s.state);
          // A researcher put back to sleep is closed, its proposal still waiting on the person.
          const raisable = seen.filter((s) => shownBefore.get(s.id) !== shownOf.get(s.id) && (!s.isClosed || shownOf.get(s.id) === "to-validate"));
          if (raisable.length === 0) return changed;
          // A push that fails never costs the tick's changes.
          try {
            const choice = await readChoice();
            const raised = raisable.filter(
              // sessions-live FR-42: the bug monitor has no « Me notifier », a switch stored before included.
              (s) => {
                const state = shownOf.get(s.id) ?? s.state;
                return (choice.states as ShownState[]).includes(state) || (choice.notify.includes(s.id) && !s.isBugMonitor && FLAG_STATES.has(state));
              },
            );
            if (raised.length === 0) return changed;
            const targets = await devices.list();
            if (targets.length === 0) return changed;
            const vapid = await keys();
            const projectNames = new Map(list.projects.map((p) => [p.id, p.name]));
            await Promise.allSettled(raised.flatMap((s) => targets.map((device) => send(device, payloadOf(s, shownOf.get(s.id) ?? s.state, projectNames), vapid))));
          } catch (error) {
            console.error("push failed:", error instanceof Error ? error.message : error);
          }
          return changed;
        },
      };
    },
  };
}

export type PushService = ReturnType<typeof createPushService>;
