import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { isSamePlace, type InstancePlace, type InstanceReader, type InstanceRecord, type InstanceTool, type InstanceTurn } from "../projects/projects.instance.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { stateOfWait } from "./sessions.attention.js";
import { INSTANCE_TURN_TITLE, messageOf, storeOf } from "./sessions.orchestrators.js";
import type { InstanceLoans } from "./sessions.loan.js";
import type { ReplyQueue } from "./sessions.queue.js";
import { isLive as isAtWork, type Session } from "./sessions.schema.js";
import type { SessionService } from "./sessions.service.js";

// `session` BR-118, `server` BR-13, BR-15: the sessions that wait for the one instance of their project's app, each given its
// turn and resumed with one message; what a session that is gone, or whose turn ended, still holds is freed.

export const INSTANCE_TURN_PROMPT = `${INSTANCE_TURN_TITLE}\n\nL'instance de l'app est à toi pour ton test navigateur. Reprends là où tu t'es arrêté : \`instance.mjs claim\` d'abord, puis le test.`;

// A turn whose resume shows nothing by then passes on; a session the list does not hold yet may still show.
export const TAKE_MS = 2 * 60_000;
// A session whose resume failed lets the others go first that long.
const RETRY_MS = 60_000;

const isSession = (id: string) => (p: InstancePlace) => p.kind === "session" && p.sessionId === id;
// sessions-live FR-256: « #{n} {branche} en test ».
type TicketOfBranch = (gitDir: string, branch: string) => number | null;
type Waiting = Pick<Session, "id" | "projectId" | "state" | "isClosed" | "isArchived" | "pendingWork" | "replyBlock">;

export function createInstanceWaits({ reader, tool }: { reader: InstanceReader; tool: InstanceTool }) {
  // The repositories whose ports a program outside selo holds, as the plugin last said.
  const foreignIn = new Set<string>();
  let states: ReadonlyMap<string, "working" | "awaiting-answer"> = new Map();

  const waitOf = (id: string, gitDir: string, rec: InstanceRecord, ticketOfBranch: TicketOfBranch): Session["instanceWait"] => {
    const at = rec.places.findIndex(isSession(id));
    if (at < 0) return null;
    const first = rec.places[0]!;
    const held =
      rec.holder ??
      (foreignIn.has(gitDir) ? { kind: "foreign" as const, sessionId: null, branch: null, since: null, isReturning: false }
      : at > 0 ? { kind: first.kind, sessionId: first.sessionId ?? null, branch: first.branch ?? null, since: null, isReturning: false }
      : null);
    return {
      rank: at + 1,
      since: rec.places[at]!.since,
      // Behind a test or another place, or an app about to start again, it goes on without anybody.
      isForPerson: at === 0 && held !== null && held.kind !== "session" && !held.isReturning,
      holder: held === null ? null : { kind: held.kind, sessionId: held.sessionId, branch: held.branch, ticketId: held.kind === "branch" && held.branch !== null ? ticketOfBranch(gitDir, held.branch) : null, since: held.since },
    };
  };

  return {
    foreignIn,
    // For one read of the sessions, each repository's record read once: a session's wait, null while its turn runs.
    reader(ticketOfBranch: TicketOfBranch): (s: Waiting) => Session["instanceWait"] {
      const records = new Map<string, InstanceRecord | null>();
      return (s) => {
        if (s.state !== "turn-ended" || !isAtWork(s) || s.replyBlock === "gone") return null;
        if (!records.has(s.projectId)) records.set(s.projectId, reader.read(s.projectId));
        const rec = records.get(s.projectId) ?? null;
        return rec === null ? null : waitOf(s.id, s.projectId, rec, ticketOfBranch);
      };
    },
    // The waiting sessions of the last read, for what reads the export itself (`ticket` BR-15): the state each counts as.
    seen: (sessions: Pick<Session, "id" | "instanceWait">[]) => {
      states = new Map(sessions.flatMap((s) => (s.instanceWait === null ? [] : [[s.id, stateOfWait(s.instanceWait)] as const])));
    },
    stateOf: (id: string) => states.get(id) ?? null,
    // BR-118: a reply sent to a session leaves its place; the one it takes again is the last.
    async leave(s: Pick<Session, "id" | "projectId">): Promise<void> {
      if (reader.read(s.projectId)?.places.some(isSession(s.id)) === true) await tool.run(s.projectId, "release", s.id);
    },
  };
}
export type InstanceWaits = ReturnType<typeof createInstanceWaits>;

// The turn Selo Ops last sent a message for, per repository: `at`, when it went.
const sentSchema = z.record(z.string(), z.object({ sessionId: z.string(), since: z.string(), runId: z.string(), at: z.string() }));

// A question in its text ends a turn; one a dialog holds does not.
const isTurnOver = (s: Session) =>
  s.state === "turn-ended" || s.state === "job-done" || s.state === "awaiting-commit" || (s.state === "awaiting-answer" && s.waits.length === 0 && s.replyBlock !== "waiting" && s.replyBlock !== "cli_off");
// BR-15: stopped, crashed, archived, closed or open for its work alone (`session` BR-117).
const isOut = (s: Session) => !isAtWork(s) || s.state === "stopped";

export function createInstanceTurns({
  waits,
  reader,
  tool,
  sessions,
  replyQueue,
  loans,
  roots,
  appSettings,
  isHeld,
  isGiver,
  disabledAgentIds,
  isLive,
  hasRunningTask,
  clock,
}: {
  waits: Pick<InstanceWaits, "foreignIn">;
  reader: InstanceReader;
  tool: InstanceTool;
  sessions: Pick<SessionService, "all">;
  replyQueue: Pick<ReplyQueue, "resume" | "isReplying">;
  loans: Pick<InstanceLoans, "giveBack">;
  // The projects' base checkouts, a record outliving its sessions.
  roots: () => string[];
  appSettings: Pick<AppSettingsRepository, "read" | "write" | "isCliLaunch">;
  isHeld: () => Promise<boolean>;
  // The API of Selo Ops' base checkout alone.
  isGiver: () => boolean;
  disabledAgentIds: () => Promise<ReadonlySet<string>>;
  // A live Claude process has the session.
  isLive: (id: string) => boolean;
  // Its last stop left a command running in the background, as the export says.
  hasRunningTask: (id: string) => boolean;
  clock: Clock;
}) {
  const store = storeOf(appSettings, "instanceTurns", sentSchema, {});
  const retryAt = new Map<string, number>();
  const isOlder = (iso: string) => clock.now().getTime() - Date.parse(iso) >= TAKE_MS;

  const passOn = async (gitDir: string, id: string) => {
    retryAt.set(id, clock.now().getTime() + RETRY_MS);
    await tool.run(gitDir, "pass", id);
  };

  // Recorded before it goes, so that a restart never sends it twice. Not awaited by the tick: a stop takes seconds.
  const send = async (gitDir: string, s: Session, turn: InstanceTurn) => {
    const record = () => store((all) => ({ ...all, [gitDir]: { sessionId: s.id, since: turn.since, runId: s.runId, at: clock.now().toISOString() } }));
    await record();
    void replyQueue
      .resume(s, INSTANCE_TURN_PROMPT)
      // What the stopped process still wrote before the resume is no sign of the turn.
      .then(record, async (error: unknown) => {
        console.error(`session ${s.id} not resumed for its turn on the instance:`, messageOf(error));
        await passOn(gitDir, s.id);
      })
      .catch((error: unknown) => console.error(`session ${s.id}'s turn on the instance not recorded:`, messageOf(error)));
  };

  // The turn under way: sent when it was not, given back once its session's turn ended, passed on when nothing took it.
  const settleTurn = async (gitDir: string, turn: InstanceTurn, s: Session | undefined) => {
    const id = turn.sessionId;
    if (replyQueue.isReplying(id)) return;
    if (s === undefined ? isOlder(turn.since) : isOut(s) || s.quotaWait !== null) {
      await tool.run(gitDir, "release", id);
      return;
    }
    if (s === undefined) return;
    // `server` BR-13: a test that runs in the background goes on after its session's turn, for as long as its process lives.
    if (s.state === "turn-ended" && hasRunningTask(id) && isLive(id)) return;
    if (turn.given !== "selo-ops") {
      // One that died before the export saw it again never shows its end.
      if (isTurnOver(s) && (Date.parse(s.updatedAt) > Date.parse(turn.since) || (isOlder(turn.since) && !isLive(id)))) await tool.run(gitDir, "release", id);
      return;
    }
    const known = (await store((all) => all))[gitDir];
    const sent = known?.sessionId === id && known.since === turn.since ? known : null;
    if (sent === null) {
      // At work already, it finds the turn at its own `claim`.
      if (!isTurnOver(s)) await store((all) => ({ ...all, [gitDir]: { sessionId: id, since: turn.since, runId: s.runId, at: clock.now().toISOString() } }));
      else if (s.replyBlock === null && (await canSend())) await send(gitDir, s, turn);
      else await passOn(gitDir, id);
      return;
    }
    if (!isTurnOver(s)) return;
    if (s.runId !== sent.runId || Date.parse(s.updatedAt) > Date.parse(sent.at)) await tool.run(gitDir, "release", id);
    else if (isOlder(sent.at)) await passOn(gitDir, id);
  };

  // `session` BR-68, `settings` BR-05.
  const canSend = async () => (await appSettings.isCliLaunch()) && !(await isHeld());

  const giveNext = async (gitDir: string, rec: InstanceRecord, byId: ReadonlyMap<string, Session>) => {
    if (rec.holder === null) {
      const { holder } = await tool.run(gitDir, "status");
      if (holder?.kind === "foreign") waits.foreignIn.add(gitDir);
      else waits.foreignIn.delete(gitDir);
    } else waits.foreignIn.delete(gitDir);
    const isSending = await canSend();
    const disabled = await disabledAgentIds();
    const now = clock.now().getTime();
    for (const place of rec.places) {
      // The app the person runs is no obstacle to their own test.
      if (place.kind === "branch") {
        await tool.run(gitDir, "give", "--branch", place.branch ?? "");
        return;
      }
      const s = byId.get(place.sessionId ?? "");
      const isTaken = waits.foreignIn.has(gitDir) || (rec.holder !== null && !isSamePlace(rec.holder.root, place.root));
      if (isTaken || !isSending || s === undefined || s.instanceWait === null || s.replyBlock !== null || disabled.has(s.id) || replyQueue.isReplying(s.id) || now < (retryAt.get(s.id) ?? 0)) continue;
      const { action } = await tool.run(gitDir, "give", s.id);
      const turn = reader.read(gitDir)?.turn;
      if (action === "given" && turn?.sessionId === s.id) await send(gitDir, s, turn);
      return;
    }
  };

  const settleRepo = async (gitDir: string, byId: ReadonlyMap<string, Session>) => {
    const before = reader.read(gitDir);
    if (before === null) return;
    if (before.turn !== null) await settleTurn(gitDir, before.turn, byId.get(before.turn.sessionId));
    for (const { kind, sessionId, since } of before.places) {
      if (kind !== "session" || sessionId == null) continue;
      const s = byId.get(sessionId);
      // One the usage limit stopped goes on later: its place waits.
      const isLeft = s === undefined ? isOlder(since) : isOut(s) || (s.state === "job-done" && Date.parse(s.updatedAt) > Date.parse(since));
      if (isLeft) await tool.run(gitDir, "release", sessionId);
    }
    const rec = reader.read(gitDir);
    if (rec === null || rec.places.length === 0) waits.foreignIn.delete(gitDir);
    else if (rec.turn === null && rec.loan === null) await giveNext(gitDir, rec, byId);
    if (rec?.turn === null && rec.loan !== null) await loans.giveBack(gitDir, rec.loan);
  };

  return {
    // `server` BR-13, BR-16: what the plugin asks before it takes a place: can Selo Ops send this session its turn.
    async canResume(id: string | undefined): Promise<boolean> {
      if (id === undefined || !isGiver() || !(await appSettings.isCliLaunch())) return false;
      const s = (await sessions.all()).sessions.find((x) => x.id === id);
      if (s === undefined || (await disabledAgentIds()).has(id)) return false;
      // Asked from its own turn: at work in the background, its last reply maybe not shown yet.
      return s.replyBlock === null || (s.isInBackground && (s.replyBlock === "working" || s.replyBlock === "replied"));
    },

    async tick(): Promise<void> {
      if (!isGiver()) return;
      const list = (await sessions.all()).sessions;
      const byId = new Map(list.map((s) => [s.id, s]));
      const gitDirs = new Map([...roots().map((root) => `${root}/.git`), ...list.map((s) => s.projectId)].map((dir) => [dir.replace(/\\/g, "/").toLowerCase(), dir]));
      for (const gitDir of gitDirs.values()) {
        try {
          await settleRepo(gitDir, byId);
        } catch (error) {
          console.error(`the instance's queue of ${gitDir} failed:`, messageOf(error));
        }
      }
    },
  };
}
export type InstanceTurns = ReturnType<typeof createInstanceTurns>;
