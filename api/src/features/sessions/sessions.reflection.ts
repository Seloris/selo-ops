import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { BusinessRuleError, ConflictError, NotFoundError } from "../../shared/errors.js";
import { lastFencedBlockOf } from "../qa/qa.service.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import type { SessionFile } from "./sessions.export.js";
import { cut, messageOf } from "./sessions.orchestrators.js";
import type { Reflection, ReflectionSummary, Session, SessionsResponse } from "./sessions.schema.js";
import type { SessionService } from "./sessions.service.js";

// `reflection` BR-01 to BR-05: Selo Ops' own data of the reflections, one row of `app_settings`.
const KEY = "reflections";
export const REFLECTION_FENCE = "reflection";
const BLOCK_MAX = 100_000;
const TEXT_MAX = 2000;
const CHANGE_MAX = 20_000;
const ITEMS_MAX = 20;
const PROMPT_MAX = 4000;
// shortcut: the blocking points seen live are kept for the newest 200 works, 20 each; an older work's are lost.
const SEEN_WORKS = 200;
const SEEN_PER_WORK = 20;
const RETRY_MS = 60_000;
// A reflection due or sent past these is given up (`failed`), its worktree freed.
const TRIES_MAX = 5;
const AGE_MAX_MS = 24 * 3_600_000;
// The newest 500 records kept, as `reviews`.
const RECORDS_MAX = 500;
// A turn that ended: its reply is there to read.
const ENDED = new Set<Session["state"]>(["turn-ended", "job-done", "awaiting-commit", "stopped"]);

// A proposal's or a note's path, as the model wrote it: inside the project, never absolute nor climbing out, never git's
// own folder, a secrets file or a settings file.
const relativePath = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine((p) => {
    const parts = p.split(/[\\/]/);
    const name = (parts.at(-1) ?? "").toLowerCase();
    return !/^([\\/~]|[A-Za-z]:)/.test(p) && !parts.includes("..") && !parts.some((part) => part.toLowerCase() === ".git") && !name.startsWith(".env") && !/^settings.*\.json$/.test(name);
  });
// `reflection` BR-04: the only files a reflection writes alone.
const NOTE_FILES = [".claude/rules/memory.md", ".planning/technical-debt.md"];
const text = (max: number) => z.string().trim().min(1).max(max);

// `reflection` BR-03, BR-04: the skill's reply block; non-strict, so that an unknown key is dropped, never refused.
export const reflectionBlockSchema = z.object({
  work: text(200),
  retro: relativePath,
  commit: z.string().trim().regex(/^[0-9a-f]{4,40}$/i),
  blockers: z.array(z.object({ what: text(TEXT_MAX), cause: text(TEXT_MAX) })).max(ITEMS_MAX),
  done: z
    .array(z.object({ destination: z.enum(["memory", "failing-test", "debt"]), file: relativePath.refine((f) => NOTE_FILES.includes(f.replace(/\\/g, "/"))), text: text(TEXT_MAX) }))
    .max(ITEMS_MAX),
  proposals: z.array(z.object({ scope: z.enum(["project", "plugin"]), file: relativePath, title: text(200), text: text(TEXT_MAX), change: z.string().max(CHANGE_MAX) })).max(ITEMS_MAX),
});
type Block = z.infer<typeof reflectionBlockSchema>;

// The block read from the reply's text: anything it cannot read is no reflection, never a throw.
export function parseReflectionBlock(body: string | undefined): Block | null {
  if (body === undefined || body.length > BLOCK_MAX) return null;
  try {
    return reflectionBlockSchema.safeParse(JSON.parse(body)).data ?? null;
  } catch {
    return null;
  }
}

const proposalSchema = reflectionBlockSchema.shape.proposals.element.extend({
  status: z.enum(["waiting", "accepted", "refused"]),
  settledAt: z.string().nullable(),
  ticketId: z.number().int().nullable(),
});
// `before`: merged before Selo Ops followed the reflections (never sent); `off`: « Réflexion » « Non »; `none`: no
// blocking point (« Réflexion : rien »); `due`: to send; `sent`: running; `done`: its block read; `failed`: none read, or
// given up (`TRIES_MAX`, `AGE_MAX_MS`).
const recordSchema = z.object({
  // The project as `/v1/projects` names it (its dev agent, its settings), and as the sessions list does.
  projectId: z.string(),
  listProjectId: z.string(),
  worktree: z.string(),
  folder: z.string(),
  title: z.string(),
  state: z.enum(["before", "off", "none", "due", "sent", "done", "failed"]),
  // What Selo Ops knew, sent with the prompt.
  known: z.array(z.string()),
  sentRunId: z.string().nullable(),
  // When it was recorded, which its age counts from.
  at: z.string(),
  // The sends tried, and when a failed one may go again: kept in the row, so that a restart never sends it twice.
  tries: z.number().int().default(0),
  retryAt: z.string().nullable().default(null),
  result: reflectionBlockSchema.pick({ retro: true, commit: true, blockers: true, done: true }).nullable(),
  proposals: z.array(proposalSchema),
});
type ReflectionRecord = z.infer<typeof recordSchema>;
const storeSchema = z.object({
  // A record that cannot be read is dropped alone, the others kept.
  records: z.record(z.string(), z.unknown()).transform((all) => {
    const records: Record<string, ReflectionRecord> = {};
    for (const [id, value] of Object.entries(all)) {
      const parsed = recordSchema.safeParse(value);
      if (parsed.success) records[id] = parsed.data;
    }
    return records;
  }),
  // The blocking points only seen while they last (a permission, a conflict at the merge), by session, keyed once each.
  seen: z.record(z.string(), z.record(z.string(), z.string())).catch({}),
});
type Store = z.infer<typeof storeSchema>;

const minutes = (from: string, to: string) => Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 60_000));

// `reflection` BR-01: the blocking points the export keeps of a work, its main runs oldest first: each question and how
// long it waited, each stop or error, each corrections pass asked in its review (`session` BR-88: a `pilot` run whose
// request, the prompt past its skill, is `fix {points and line comments} --review …`) or on its plan (`blueprint revise`).
// A stop Selo Ops made itself (`selfStopped`: a landing's, a reply's) is none.
// shortcut: runs and trail entries the export dropped are not read, and a request past the export's 200 characters is cut;
// a permission and a review finding left open are not kept there (a permission is seen live, `seenOf`); the session
// adds what it saw itself.
export function blockersOf(file: SessionFile | undefined, selfStopped: ReadonlySet<string> = new Set()): string[] {
  if (file === undefined) return [];
  const runs = file.runs.filter((r) => !r.agentId).sort((a, b) => a.since.localeCompare(b.since));
  const found: string[] = [];
  for (const run of runs) {
    const request = run.request ?? "";
    if (run.skill === "pilot" && /^fix\s/.test(request)) found.push(`Corrections demandées en review : ${cut(request.slice(4).replace(/\s--(review|worktree|questions)\b.*$/, "").trim(), 500)}`);
    if (run.skill === "blueprint" && /^revise\s/.test(request)) found.push(`Plan à corriger : ${cut(request.slice(7).trim(), 500)}`);
    const isSelfStopped = selfStopped.has(`${file.sessionId}:${run.id}`);
    const asked = run.trail.filter((t) => t.phase === "awaiting-answer").length;
    let isStopped = false;
    run.trail.forEach((t, i) => {
      if (t.phase === "awaiting-answer") {
        const question = asked === 1 && run.question ? ` : « ${cut(run.question, 200)} »` : "";
        found.push(`Une question t'a attendu ${String(minutes(t.at, run.trail[i + 1]?.at ?? run.updatedAt))} min${question}`);
      }
      if (t.phase === "stopped" && !isStopped && !isSelfStopped) {
        isStopped = true;
        found.push(`La session s'est arrêtée${run.error ? ` : ${cut(run.error, 300)}` : ""}`);
      }
    });
    if (!isStopped && run.error) found.push(`Erreur : ${cut(run.error, 300)}`);
  }
  return found;
}

// `reflection` BR-01: what only shows while it lasts, keyed so that each counts once: a permission asked, a conflict at the merge.
function seenOf(s: Session, conflicts: Map<string, string | null>): [string, string][] {
  const permissions = s.waits
    .filter((w) => w.kind === "permission")
    .map((w): [string, string] => [`p:${w.stamp}`, `Une permission a été demandée : ${cut(w.summary ?? w.toolName ?? "un outil", 200)}`]);
  const conflict = conflicts.get(s.id);
  return conflict === undefined ? permissions : [...permissions, [`c:${s.id}`, `Conflit au merge${conflict === null ? "" : ` : ${cut(conflict, 300)}`}`]];
}

const twinKey = (projectId: string, p: Pick<ReflectionRecord["proposals"][number], "scope" | "file" | "title">) =>
  `${projectId}|${p.scope}|${p.file.replace(/\\/g, "/").toLowerCase()}|${p.title.replace(/\s+/g, " ").trim().toLowerCase()}`;

export function createReflections({
  appSettings,
  opsExport,
  sessions,
  projectIdOf,
  reflectionOf,
  devAgents,
  tickets,
  seloOps,
  notify,
  selfStops,
  isHeld,
  clock,
}: {
  appSettings: Pick<AppSettingsRepository, "read" | "write">;
  opsExport: { read(): { sessions: SessionFile[] } };
  sessions: Pick<SessionService, "reply" | "lastExchange">;
  // `bug-monitor` BR-01: the project one of whose checkouts is this folder.
  projectIdOf: (folder: string) => string | null;
  // `settings` BR-27: the project's « Réflexion », `notes`, `propose` or `off`.
  reflectionOf: (projectId: string) => Promise<string>;
  devAgents: { handOff(projectId: string, input: { title: string; request: string }): Promise<unknown> };
  tickets: { create(projectId: string, input: { type: "dev"; title: string; fields: { description: string; evidence?: string } }): { id: number } };
  seloOps: () => { id: string } | null;
  // `reflection` BR-05: the notification centre only, never a push.
  notify: (row: { sessionId: string; projectId: string; title: string }) => Promise<void>;
  // `session` BR-26, BR-28: the runs Selo Ops stopped itself (a landing's stop, a reply's), keyed `{session}:{run}`.
  selfStops: () => Promise<ReadonlySet<string>>;
  isHeld: () => Promise<boolean>;
  clock: Clock;
}) {
  const read = async (): Promise<Store | null> => {
    const raw = await appSettings.read(KEY);
    // A row that cannot be read reads as none: the next tick takes what merged before as history, never sent again.
    return raw === null || raw === undefined ? null : (storeSchema.safeParse(raw).data ?? null);
  };
  const withRecord = (st: Store, id: string, r: ReflectionRecord): Store => ({ ...st, records: { ...st.records, [id]: r } });
  // One change at a time, so that the tick and a click never lose each other's write.
  let chain: Promise<unknown> = Promise.resolve();
  const change = <T>(fn: (s: Store | null) => { next: Store | null; result: T }): Promise<T> => {
    const run = chain.then(async () => {
      const before = await read();
      const { next, result } = fn(before);
      if (next !== null && next !== before) await appSettings.write(KEY, next);
      return result;
    });
    chain = run.catch(() => undefined);
    return run;
  };
  // A due or sent record whose state still is `state`, given up: no reply will read it, its worktree freed.
  const fail = (id: string, state: ReflectionRecord["state"]) =>
    change((st) => {
      const now = st?.records[id];
      return { next: st === null || now?.state !== state ? st : withRecord(st, id, { ...now, state: "failed", retryAt: null }), result: undefined };
    });
  // One settling at a time per session: its proposals are written back whole, and a double « Oui » hands its work once.
  const settlings = new Map<string, Promise<unknown>>();

  const waitingTwins = (records: Store["records"], sessionId: string, r: ReflectionRecord, p: ReflectionRecord["proposals"][number]) =>
    Object.entries(records).filter(([id, o]) => id !== sessionId && o.state === "done" && o.proposals.some((q) => q.status === "waiting" && twinKey(o.projectId, q) === twinKey(r.projectId, p)));

  const stateOf = (r: ReflectionRecord) => (r.state === "done" ? "done" : r.state === "none" ? "none" : "running");
  const view = (records: Store["records"], sessionId: string, r: ReflectionRecord): Reflection => ({
    sessionId,
    state: stateOf(r),
    retro: r.result?.retro ?? null,
    commit: r.result?.commit ?? null,
    blockers: r.result?.blockers ?? r.known.map((what) => ({ what, cause: null })),
    done: r.result?.done ?? [],
    proposals: r.proposals.map((p, index) => ({ ...p, index, alsoSeenOn: p.status === "waiting" ? waitingTwins(records, sessionId, r, p).map(([, o]) => o.title) : [] })),
  });
  const isShown = (r: ReflectionRecord) => r.state === "none" || r.state === "due" || r.state === "sent" || r.state === "done";

  // `reflection` BR-01, BR-02: the works a landing merged, each with its worktree, by the session that developed it.
  const mergedOf = (list: SessionsResponse) => {
    const merged = new Map<string, string>();
    const conflicts = new Map<string, string | null>();
    for (const l of list.sessions) {
      for (const w of l.landingWorks) {
        if (w.sessionId === null) continue;
        if (w.step === "merged") merged.set(w.sessionId, w.worktree);
        if (w.step === "conflict") conflicts.set(w.sessionId, w.reason);
      }
    }
    return { merged, conflicts };
  };

  const send = async (s: Session, r: ReflectionRecord) => {
    // Marked `sent` before the reply, so that neither the next tick nor a restart meanwhile sends it twice.
    const isMarked = await change((st) => {
      const now = st?.records[s.id];
      if (st === null || now?.state !== "due") return { next: st, result: false };
      return { next: withRecord(st, s.id, { ...now, state: "sent", sentRunId: s.runId, tries: now.tries + 1, retryAt: null }), result: true };
    });
    if (!isMarked) return;
    try {
      await sessions.reply(s.id, { prompt: cut(`/selo-flow:reflect ${r.worktree} ${r.known.join(" ; ")}`, PROMPT_MAX), runId: s.runId });
    } catch (error) {
      console.error(`session ${s.id} not sent its reflection:`, messageOf(error));
      // Due again a minute later, given up after `TRIES_MAX` sends.
      await change((st) => {
        const now = st?.records[s.id];
        if (st === null || now?.state !== "sent" || now.sentRunId !== s.runId) return { next: st, result: undefined };
        const isLast = now.tries >= TRIES_MAX;
        return { next: withRecord(st, s.id, { ...now, state: isLast ? "failed" : "due", sentRunId: null, retryAt: isLast ? null : new Date(clock.now().getTime() + RETRY_MS).toISOString() }), result: undefined };
      });
    }
  };

  // `reflection` BR-03, BR-04: the reflection's turn read once it ended; a block it cannot read shows no reflection.
  const settleRun = async (s: Session, r: ReflectionRecord) => {
    let body: string | undefined;
    try {
      const { page } = await sessions.lastExchange(s.id);
      body = page === null ? undefined : lastFencedBlockOf(page.messages, REFLECTION_FENCE);
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
    }
    const block = parseReflectionBlock(body);
    const waiting = block?.proposals.length ?? 0;
    // `reflection` BR-04: under « Tout proposé » nothing is written alone; a note it says it wrote is not shown.
    const done = block === null || (await service.settingOf(r.projectId)) === "propose" ? [] : block.done;
    await change((st) => {
      if (st === null || st.records[s.id]?.state !== "sent") return { next: st, result: undefined };
      const next: ReflectionRecord =
        block === null
          ? { ...r, state: "failed" }
          : { ...r, state: "done", result: { retro: block.retro, commit: block.commit, blockers: block.blockers, done }, proposals: block.proposals.map((p) => ({ ...p, status: "waiting", settledAt: null, ticketId: null })) };
      return { next: { ...st, records: { ...st.records, [s.id]: next } }, result: undefined };
    });
    if (waiting > 0) {
      await notify({ sessionId: s.id, projectId: r.projectId, title: `${s.title} — ${String(waiting)} amélioration${waiting > 1 ? "s" : ""} à valider` }).catch((error: unknown) =>
        console.error(`session ${s.id}'s reflection not notified:`, messageOf(error)),
      );
    }
  };

  const service = {
    // On the watch's tick: what is seen live recorded, each work merged since given its reflection once, each sent one read.
    // Gives the sessions whose reflection is due or sent, which raise no push, event nor archive meanwhile.
    async tick(list: SessionsResponse): Promise<Set<string>> {
      try {
        const { merged, conflicts } = mergedOf(list);
        const byId = new Map(list.sessions.map((s) => [s.id, s]));
        const settingOf = new Map<string, string>();
        for (const id of merged.keys()) {
          const s = byId.get(id);
          const projectId = s === undefined ? null : projectIdOf(s.folder);
          if (projectId !== null && !settingOf.has(projectId)) settingOf.set(projectId, await service.settingOf(projectId));
        }
        const files = new Map(opsExport.read().sessions.map((f) => [f.sessionId, f]));
        const selfStopped = await selfStops();
        const now = clock.now().toISOString();
        const store = await change((st) => {
          // The first tick ever: what merged before is history, never sent a reflection.
          const isBaseline = st === null;
          const records = { ...(st?.records ?? {}) };
          const seen = { ...(st?.seen ?? {}) };
          let isChanged = isBaseline;
          for (const s of list.sessions) {
            if (records[s.id] !== undefined || s.isArchived) continue;
            const fresh = seenOf(s, conflicts).filter(([key]) => seen[s.id]?.[key] === undefined);
            // Full, it takes no more: rewritten on no tick.
            if (fresh.length === 0 || Object.keys(seen[s.id] ?? {}).length >= SEEN_PER_WORK) continue;
            const kept = Object.entries({ ...seen[s.id], ...Object.fromEntries(fresh) }).slice(0, SEEN_PER_WORK);
            delete seen[s.id];
            seen[s.id] = Object.fromEntries(kept);
            isChanged = true;
          }
          for (const [id, worktree] of merged) {
            const s = byId.get(id);
            if (s === undefined || records[id] !== undefined) continue;
            const known = [...blockersOf(files.get(id), selfStopped), ...Object.values(seen[id] ?? {})];
            const projectId = projectIdOf(s.folder) ?? s.projectId;
            const setting = settingOf.get(projectId) ?? "notes";
            const state = isBaseline ? "before" : setting === "off" ? "off" : known.length === 0 ? "none" : "due";
            records[id] = { projectId, listProjectId: s.projectId, worktree, folder: s.folder, title: s.title, state, known, sentRunId: null, at: now, tries: 0, retryAt: null, result: null, proposals: [] };
            delete seen[id];
            isChanged = true;
          }
          // The newest records kept, never one still due or sent, nor one a listed landing still shows merged (it would be
          // recorded again).
          const settled = Object.entries(records)
            .filter(([id, r]) => r.state !== "due" && r.state !== "sent" && !merged.has(id))
            .sort(([, a], [, b]) => b.at.localeCompare(a.at));
          for (const [id] of settled.slice(RECORDS_MAX)) {
            delete records[id];
            isChanged = true;
          }
          const works = Object.keys(seen);
          for (const id of works.slice(0, Math.max(0, works.length - SEEN_WORKS))) delete seen[id];
          const next = isChanged ? { records, seen } : st;
          return { next, result: next };
        });
        const reflecting = new Set<string>();
        if (store === null) return reflecting;
        const isQuotaHeld = await isHeld();
        const nowMs = clock.now().getTime();
        for (const [id, r] of Object.entries(store.records)) {
          if (r.state !== "due" && r.state !== "sent") continue;
          const s = byId.get(id);
          reflecting.add(id);
          // A session no reply will ever reach, or a reflection that never went or never ended: given up, its worktree freed.
          if (s?.isArchived === true || s?.replyBlock === "archived" || s?.replyBlock === "gone" || nowMs - Date.parse(r.at) > AGE_MAX_MS) {
            await fail(id, r.state);
            reflecting.delete(id);
            continue;
          }
          if (s === undefined) continue;
          if (r.state === "due") {
            if (s.replyBlock !== null || isQuotaHeld || (r.retryAt !== null && nowMs < Date.parse(r.retryAt))) continue;
            // Not awaited: a reply waits for the session's process to end.
            void send(s, r);
          } else if (s.runId !== r.sentRunId && ENDED.has(s.state)) {
            await settleRun(s, r);
          }
        }
        return reflecting;
      } catch (error) {
        console.error("reflections failed:", messageOf(error));
        return new Set();
      }
    },

    async settingOf(projectId: string): Promise<string> {
      try {
        return await reflectionOf(projectId);
      } catch {
        return "notes";
      }
    },

    // sessions-live FR-212, FR-213: each work's reflection shown, its blocking points and proposals waiting counted.
    async summaries(): Promise<ReflectionSummary[]> {
      const st = await read();
      return Object.entries(st?.records ?? {}).flatMap(([sessionId, r]) => {
        if (!isShown(r)) return [];
        return [{ sessionId, projectId: r.listProjectId, state: stateOf(r), blockerCount: (r.result?.blockers ?? r.known).length, waitingCount: r.proposals.filter((p) => p.status === "waiting").length }];
      });
    },

    async one(sessionId: string): Promise<Reflection> {
      const st = await read();
      const r = st?.records[sessionId];
      if (st === null || r === undefined || !isShown(r)) throw new NotFoundError("Reflection", sessionId);
      return view(st.records, sessionId, r);
    },

    // `reflection` BR-05: « Oui » hands a project's change to its dev agent, a plugin's to a « Dev » ticket of Selo Ops'
    // project; its waiting twins of other works settled with it; the change itself never applied here.
    async settle(sessionId: string, index: number, isAccepted: boolean): Promise<Reflection> {
      const previous = settlings.get(sessionId) ?? Promise.resolve();
      const run = previous.catch(() => undefined).then(async () => {
        const st = await read();
        const r = st?.records[sessionId];
        if (st === null || r === undefined || r.state !== "done") throw new NotFoundError("Reflection", sessionId);
        const p = r.proposals[index];
        if (p === undefined) throw new NotFoundError("Proposal", index);
        if (p.status !== "waiting") throw new ConflictError("proposal_settled", "The proposal is settled already");
        let ticketId: number | null = null;
        if (isAccepted && p.scope === "project") {
          await devAgents.handOff(r.projectId, { title: p.title, request: `${p.text}\n\nFichier : ${p.file}\n\nChangement proposé :\n${p.change}` });
        }
        if (isAccepted && p.scope === "plugin") {
          const own = seloOps();
          if (own === null) throw new BusinessRuleError("selo_ops_unknown", "Selo Ops' own project is not in the export");
          ticketId = tickets.create(own.id, { type: "dev", title: p.title, fields: { description: cut(`${p.text}\n\nFichier du plugin : ${p.file}`, 4000), ...(p.change.trim() === "" ? {} : { evidence: cut(p.change, 8000) }) } }).id;
        }
        // Its change dropped once settled: the dev agent or the ticket holds it.
        const settled = { status: isAccepted ? ("accepted" as const) : ("refused" as const), settledAt: clock.now().toISOString(), ticketId, change: "" };
        const key = twinKey(r.projectId, p);
        return change((cur) => {
          if (cur === null) return { next: cur, result: undefined };
          const records = Object.fromEntries(
            Object.entries(cur.records).map(([id, o]) => [
              id,
              { ...o, proposals: o.proposals.map((q, i) => ((id === sessionId && i === index) || (id !== sessionId && q.status === "waiting" && twinKey(o.projectId, q) === key) ? { ...q, ...settled } : q)) },
            ]),
          );
          const next = { ...cur, records };
          const own = records[sessionId];
          return { next, result: own === undefined ? undefined : view(records, sessionId, own) };
        });
      });
      settlings.set(sessionId, run);
      const result = await run;
      if (result === undefined) throw new NotFoundError("Reflection", sessionId);
      return result;
    },

    // `reflection` BR-02: a work's session whose reflection will be due at its merge (one not sent yet, or none recorded
    // with a blocking point and « Réflexion » not « Non »), which a landing leaves alive so that its worktree is kept.
    async keepsAlive(s: Pick<Session, "id" | "folder">): Promise<boolean> {
      const st = await read();
      if (st === null) return false;
      const r = st.records[s.id];
      if (r !== undefined) return r.state === "due";
      const projectId = projectIdOf(s.folder);
      if (projectId !== null && (await service.settingOf(projectId)) === "off") return false;
      const file = opsExport.read().sessions.find((f) => f.sessionId === s.id);
      return blockersOf(file, await selfStops()).length > 0 || Object.keys(st.seen[s.id] ?? {}).length > 0;
    },

    // `reflection` BR-02: the folders whose reflection is still due or running, which no cleanup removes.
    async dueFolders(): Promise<string[]> {
      return Object.values((await read())?.records ?? {})
        .filter((r) => r.state === "due" || r.state === "sent")
        .map((r) => r.folder);
    },
  };
  return service;
}

export type Reflections = ReturnType<typeof createReflections>;
