import { z } from "zod";
import { entrySessionOf, pathKey, sameCommit, type LandingEntryFile } from "../projects/projects.landings.js";
import type { TicketLink } from "../tickets/tickets.service.js";
import { isFramingSkill } from "../tickets/tickets.steps.js";
import type { SessionFile } from "./sessions.export.js";

// `session` BR-117: each session's last work registered in « File de merge », its entry's folder, commit and subject, kept
// since an entry goes both when its work lands and when it is taken out of the queue; `isMerged` once read so, git asked no
// more. shortcut: never pruned, one entry per session at most; prune against the export if the list outgrows a read.
export const REGISTERED_WORKS_KEY = "registeredWorks";
const workSchema = z.object({ path: z.string(), sha: z.string(), subject: z.string(), isMerged: z.boolean().optional() });
export const registeredWorksSchema = z.record(z.string(), workSchema);
export type RegisteredWorks = z.infer<typeof registeredWorksSchema>;
type Work = z.infer<typeof workSchema>;
type Entry = Pick<LandingEntryFile, "path" | "sha" | "subject" | "workSha">;

const isIn = (file: SessionFile, path: string) => pathKey(file.root) === pathKey(path) || pathKey(file.root).startsWith(`${pathKey(path)}/`);
// Whether the work still has its entry, whatever its status.
const isInQueue = (work: Work, entries: readonly Entry[]) => entries.some((e) => pathKey(e.path) === pathKey(work.path) && sameCommit(e.sha, work.sha));

// The works after this read of the entries: each entry's, recorded on the session that made it, else, none holding it yet, on
// its worktree's last ticket session (`isOfTicket`), or the last one that wrote from it; a session recorded on it before follows its new commit (a fix of its test, a resync) while the
// work keeps its message. `isLanding`: a landing session, which only resyncs others' works.
export function withEntries(works: RegisteredWorks, entries: readonly Entry[], files: SessionFile[], isLanding: (id: string) => boolean, isOfTicket: (id: string) => boolean): RegisteredWorks {
  const next = { ...works };
  const makers = files.filter((f) => !isLanding(f.sessionId));
  for (const e of entries) {
    const work: Work = { path: e.path, sha: e.sha, subject: e.subject };
    const holders = Object.keys(works).filter((id) => works[id]?.subject === e.subject && pathKey(works[id].path) === pathKey(e.path));
    for (const id of holders) next[id] = work;
    const lastWriter = () => makers.filter((f) => isIn(f, e.path)).sort((a, b) => Number(isOfTicket(b.sessionId)) - Number(isOfTicket(a.sessionId)) || b.writtenAt.localeCompare(a.writtenAt))[0]?.sessionId;
    const maker = entrySessionOf(makers, e) ?? (holders.length > 0 ? undefined : lastWriter());
    if (maker !== undefined) next[maker] = work;
  }
  return next;
}
export const withMerged = (works: RegisteredWorks, ids: readonly string[]): RegisteredWorks =>
  Object.fromEntries(Object.entries(works).map(([id, w]) => [id, ids.includes(id) ? { ...w, isMerged: true } : w]));

// `session` BR-91: the commits of a session's work, whichever run made them but a framing one, oldest first.
export const workCommitsOf = (s: SessionFile): { sha: string; subject: string }[] =>
  [...s.runs, ...(s.current == null ? [] : [s.current])]
    .filter((r) => r.commits?.length && !isFramingSkill(r.skill))
    .sort((a, b) => Date.parse(a.since) - Date.parse(b.since))
    .flatMap((r) => (r.commits ?? []).filter((c) => c.companion !== true));

// `session` BR-117: the one rule of what is not merged yet, for the list, the counts and the archive of a child: a work
// registered, until it is on the base branch, whether its entry is there or was taken out of the queue; else a launched
// ticket's, until it reads merged or archived. A doubt of git is never a merge.
export function createPendingWorks({ files, entries, works, tickets, mergedIds, isOnBase, isInWorktree, isJobDone, isAtWork }: {
  files: ReadonlyMap<string, SessionFile>;
  entries: readonly Entry[];
  works: RegisteredWorks;
  tickets: ReadonlyMap<string, TicketLink>;
  // The sessions whose step was read « Mergé » (BR-91).
  mergedIds: ReadonlySet<string>;
  isOnBase: (file: SessionFile, commits: { sha: string; subject: string }[]) => Promise<boolean | null>;
  isInWorktree: (file: SessionFile) => boolean;
  isJobDone: (file: SessionFile) => boolean;
  isAtWork: (id: string) => boolean;
}) {
  // The sessions whose registered work this read found merged.
  const newlyMerged: string[] = [];
  const isRegisteredMerged = async (file: SessionFile, work: Work): Promise<boolean> => {
    if (isInQueue(work, entries)) return false;
    const ticket = tickets.get(file.sessionId);
    if (work.isMerged === true || ticket?.isDelivered === true) return true;
    // Git first: the ticket or the step may read merged for an earlier work of the session, so neither is recorded.
    const answer = await isOnBase(file, [work]);
    if (answer === true) newlyMerged.push(file.sessionId);
    return answer ?? (ticket?.work === "merged" || mergedIds.has(file.sessionId));
  };
  // As a ticket's step (BR-91): git silent, the folder decides.
  const isUnregisteredMerged = async (file: SessionFile): Promise<boolean> => {
    if (mergedIds.has(file.sessionId)) return true;
    const commits = workCommitsOf(file);
    return isJobDone(file) && commits.length > 0 && ((await isOnBase(file, commits)) ?? !isInWorktree(file));
  };
  const isMerged = (file: SessionFile) => {
    const work = works[file.sessionId];
    return work === undefined ? isUnregisteredMerged(file) : isRegisteredMerged(file, work);
  };
  // `ticket` BR-25: an orchestrator's ticket is merged once a child's work is, none at work nor waiting for its merge.
  const areChildrenMerged = async (ids: readonly string[]): Promise<boolean> => {
    const children = ids.flatMap((id) => files.get(id) ?? []);
    if (children.some((f) => isAtWork(f.sessionId))) return false;
    const makers = children.filter((f) => works[f.sessionId] !== undefined || workCommitsOf(f).length > 0);
    return makers.length > 0 && (await Promise.all(makers.map(isMerged))).every(Boolean);
  };
  return {
    newlyMerged,
    // `isStopped`: by the person, on its current run.
    async isPending(file: SessionFile, isStopped: boolean): Promise<boolean> {
      const id = file.sessionId;
      if (works[id] !== undefined) return !(await isMerged(file));
      const ticket = tickets.get(id);
      if (ticket?.work !== "open" || ticket.sessionId !== id || isStopped) return false;
      return !(ticket.childIds.length > 0 ? await areChildrenMerged(ticket.childIds) : await isMerged(file));
    },
  };
}
