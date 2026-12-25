import type { components } from "../../../api/schema.d.ts";

// What the page derives from the API's list: order, buckets, filters, groups and counts. Pure: no React.

// `session` BR-64: a session as the list sends it; whole (runs, trail, subagents) only from its own read, for its detail.
export type Session = components["schemas"]["SessionRow"];
export type FullSession = components["schemas"]["Session"];
export type SessionWait = components["schemas"]["SessionWait"];
export type InstanceWait = NonNullable<components["schemas"]["InstanceWait"]>;
export type Project = components["schemas"]["Project"];
export type InstalledPlugin = components["schemas"]["InstalledPlugin"];
export type SessionState = components["schemas"]["SessionState"];
export type Bucket = "todo" | "run" | "rest" | "done";
export type Grouping = "project" | "status" | "none";

// `session` BR-02: what a session reads; an agent's own states (`dev-agent` BR-09, `bug-monitor` BR-13) stay on the page,
// the API keeping its raw state for the rules that act on it (resume, events).
export type ShownState = SessionState | "paused" | "waiting" | "to-validate" | "awaiting-review" | "awaiting-guided-review";

type AgentFlags = "isBugMonitor" | "isDevAgent";

// `session` BR-93: a « Job done » whose review is neither validated nor `none`; « Terminé » otherwise.
export const isReviewWaiting = (s: Pick<Session, "state" | "review">) => s.state === "job-done" && s.review !== null && s.review.kind !== "none" && !s.review.isValidated;

// `session` BR-97: a session whose turn ended on its guided review, or whose launched one (BR-110) is ready, however its turn
// ended.
export const isGuidedWaiting = (s: Pick<Session, "state" | "guidedReview">) => s.guidedReview?.isWaiting === true && (s.guidedReview.isLaunched || s.state === "turn-ended");

// sessions-live FR-224: whether « Construction · relecture » is its step; a launched review keeps its work's own step until
// its corrections are sent.
export const isGuidedStep = (s: Pick<Session, "guidedReview" | "launchedReview">) => s.guidedReview !== null && (!s.guidedReview.isLaunched || s.launchedReview?.state === "sent");

// `session` BR-94, `project` BR-20: the review the panel shows: the run's while it waits, else a held entry's whatever the
// run says (the person replied after the footer, a later footer with no Review line, a stopped session), so that a held
// entry always has its answers, once the session's turn is over (never while a corrections pass works); null otherwise.
export function shownReviewOf(s: Pick<Session, "state" | "review" | "landingEntry">): Session["review"] {
  if (isReviewWaiting(s)) return s.review;
  const entry = s.landingEntry;
  if (entry?.isHeld !== true || !["job-done", "turn-ended", "stopped"].includes(s.state)) return null;
  if (s.review !== null) return s.review;
  // `project` BR-20: an entry whose review is unreadable is held too; its panel validates it like any other.
  if (entry.review === null) return entry.isReviewUnreadable ? { kind: "functional", reason: null, points: [], isValidated: false, pass: 1, reviewedSha: null } : null;
  return { ...entry.review, isValidated: false, pass: 1, reviewedSha: null };
}

// `dev-agent` BR-09: an agent Selo Ops stopped (switched off or « Arrêter ») is « En pause »; its open session whose turn
// ended, « En attente »; an error of its own stays « Arrêtée »; `researcher` BR-05: a research whose proposal waits,
// « À valider » while it asks the person its proposals (`session` BR-61), until the person marks them read; `session`
// BR-93: a review waiting, « Review attendue »; BR-97: a guided review waiting, « Code à relire ».
export function stateOf(s: Pick<Session, "state" | "isStopped" | "isClosed" | "isArchived" | "attention" | "review" | "guidedReview" | AgentFlags>): ShownState {
  if (s.attention?.kind === "proposals" && !s.attention.isRead) return "to-validate";
  if (isGuidedWaiting(s)) return "awaiting-guided-review";
  return isReviewWaiting(s) ? "awaiting-review" : agentOwnStateOf(s);
}

function agentOwnStateOf(s: Pick<Session, "state" | "isStopped" | "isClosed" | "isArchived" | AgentFlags>): ShownState {
  if (!s.isBugMonitor && !s.isDevAgent) return s.state;
  if (s.isStopped) return "paused";
  return s.state === "turn-ended" && isOpen(s) ? "waiting" : s.state;
}

// `session` BR-02: the order of urgency.
export const STATE_ORDER: Record<ShownState, number> = {
  "awaiting-answer": 1,
  "awaiting-guided-review": 2,
  "awaiting-permission": 3,
  "awaiting-commit": 4,
  "to-validate": 5,
  "awaiting-review": 6,
  "start-blocked": 7,
  stopped: 8,
  working: 9,
  starting: 10,
  "turn-ended": 11,
  waiting: 12,
  "job-done": 13,
  paused: 14,
};

const BUCKET: Record<ShownState, Bucket> = {
  "awaiting-answer": "todo",
  "awaiting-guided-review": "todo",
  "awaiting-permission": "todo",
  "awaiting-commit": "todo",
  "to-validate": "todo",
  "awaiting-review": "todo",
  "start-blocked": "todo",
  stopped: "todo",
  working: "run",
  starting: "run",
  "turn-ended": "rest",
  waiting: "rest",
  paused: "rest",
  "job-done": "done",
};

export const BUCKETS: Bucket[] = ["todo", "run", "rest", "done"];

export const bucketOf = (state: ShownState): Bucket => BUCKET[state];
// `session` BR-07: only a run that waits on nobody is archived without a question.
// A review waiting (`session` BR-93) and a guided review (BR-97) wait on the person.
export const isFinished = (s: Session) => !isReviewWaiting(s) && !isGuidedWaiting(s) && (bucketOf(s.state) === "rest" || bucketOf(s.state) === "done");
export const isOpen = (s: Pick<Session, "isClosed" | "isArchived">) => !s.isClosed && !s.isArchived;
// `session` BR-70: a reply stops and resumes the session, its new run not shown yet: it raises no notice nor sound, then or
// back in its state when the resume fails.
// shortcut: a new run over in the same state within one read raises none here (the API's push does); keep its run id if it bites.
export const isResuming = (s: Pick<Session, "state" | "replyBlock">) => s.state === "working" && s.replyBlock === "replied";
// `session` BR-116, sessions-live FR-254: stopped by the usage limit, resumed by Selo Ops after the reset; the state read is
// the session's own, never its trail's nor a subagent's, which copy it with theirs.
export const isQuotaWaiting = <S extends Pick<Session, "state" | "quotaWait">>(s: S): s is S & { quotaWait: NonNullable<Session["quotaWait"]> } => s.quotaWait !== null;
// sessions-live FR-254: the list once « Ne pas reprendre » is done, before it is read again.
export const withoutQuotaWait = <S extends Pick<Session, "id" | "state" | "quotaWait">>(sessions: S[], id: string): S[] =>
  sessions.map((s) => (s.id === id && isQuotaWaiting(s) ? { ...s, state: "stopped", quotaWait: null } : s));
// `session` BR-118, sessions-live FR-256: its turn ended, waiting for the one instance of its project's app.
export const isInstanceWaiting = <S extends Pick<Session, "instanceWait">>(s: S): s is S & { instanceWait: InstanceWait } => s.instanceWait !== null;
// sessions-live FR-42: a project's agents are always pinned (FR-103).
export const isAlwaysPinned = (s: Pick<Session, AgentFlags>) => s.isBugMonitor || s.isDevAgent;
// sessions-live FR-42: a stored pin, or a session always pinned.
export const isPinned = (s: Session, pinnedIds: ReadonlySet<string>) => isAlwaysPinned(s) || pinnedIds.has(s.id);
// `session` BR-35, BR-36: a session Selo Ops launched that the export has not seen yet.
export const isLaunch = (s: Pick<Session, "flow">) => s.flow === "launch";
// sessions-live FR-06, FR-137: a closed research whose proposal waits stays among the open sessions, out of « Fermées ».
export const isClosedToValidate = (s: Pick<Session, "isClosed" | "isArchived" | "pendingProposals">) => s.isClosed && !s.isArchived && s.pendingProposals > 0;
// `session` BR-04; a research done (closed) whose proposal waits is « à traiter » too (`researcher` BR-05).
// `session` BR-61: what the session asks of the person (a question, a permission, a commit, a research's proposals) marked
// read (« J'ai lu »): out of « à traiter », even when the state a research shows instead (« Arrêtée ») would be.
export const isAttentionRead = (s: Pick<Session, "attention">) => s.attention?.isRead === true;
export const isTodo = (s: Session) => (isOpen(s) || isClosedToValidate(s)) && bucketOf(stateOf(s)) === "todo" && !isAttentionRead(s);
const isListed = (s: Session) => isOpen(s) || isClosedToValidate(s);

// The age a row shows: since the archive for an archived session, since the last update otherwise.
export const ageMs = (s: Session, now: number) => now - Date.parse(s.isArchived && s.archivedAt ? s.archivedAt : s.updatedAt);

// `session` BR-61: what a session asks, marked read, ranks as a turn ended, out of « à traiter ».
const rankStateOf = (s: Session): ShownState => (isAttentionRead(s) ? "turn-ended" : stateOf(s));
const compare = (a: Session, b: Session) => STATE_ORDER[rankStateOf(a)] - STATE_ORDER[rankStateOf(b)] || Date.parse(b.updatedAt) - Date.parse(a.updatedAt);

export const sortSessions = (list: Session[]) => [...list].sort(compare);

export interface Filters {
  // null: every project.
  projectIds: Set<string> | null;
  search: string;
}

export function matches(s: Session, filters: Filters, projects: Map<string, Project>): boolean {
  if (filters.projectIds && !filters.projectIds.has(s.projectId)) return false;
  const q = filters.search.trim().toLowerCase();
  if (!q) return true;
  // sessions-live FR-86: the title (`session` BR-75), the name and the request alike.
  const hay = [s.title, s.name ?? "", s.request, s.blueprint ?? "", s.branch ?? "", worktreeOf(s.folder) ?? "", projects.get(s.projectId)?.name ?? ""].join(" ").toLowerCase();
  return hay.includes(q);
}

// sessions-live FR-52: the worktree a session's folder is in, the folder right under `.claude/worktrees/`; null in a
// base folder.
export function worktreeOf(folder: string): string | null {
  return /[\\/]\.claude[\\/]worktrees[\\/]([^\\/]+)/.exec(folder)?.[1] ?? null;
}

// sessions-live FR-155: the branch of a session running in its project's checkout, not a worktree; null otherwise, and
// for an agent or an orchestrator, which edit no code.
type CheckoutFacts = Pick<Session, "folder" | "branch" | "isOrchestrator" | "isBugMonitor" | "isDevAgent" | "isResearch" | "isRecette">;
export const baseCheckoutBranchOf = (s: CheckoutFacts): string | null =>
  worktreeOf(s.folder) !== null || s.isOrchestrator || s.isBugMonitor || s.isDevAgent || s.isResearch || s.isRecette ? null : s.branch;

// sessions-live FR-105: the detail's landing line: the session a landing session lands, the landing session of a landed
// one (« en cours » until it is done), else the landing entry of its worktree, an « Échec » winning over « mergé »; null
// when none is known.
export type LandingLine =
  | { kind: "lands" | "landing" | "landed" | "removed"; session: Session }
  | { kind: "entry"; status: "ready" | "failed"; worktree: string; isAwaitingTest: boolean }
  | null;

export function landingLineOf(s: Session, sessions: readonly Session[]): LandingLine {
  const find = (id: string | null) => (id === null ? undefined : sessions.find((c) => c.id === id));
  if (s.isLanding) {
    const landed = find(s.landingOf);
    return landed ? { kind: "lands", session: landed } : null;
  }
  const by = find(s.landedBy);
  // Open and not done, waiting on the person included, it still lands; ended with the entry « Échec », it failed.
  if (by && isOpen(by) && by.state !== "job-done") return { kind: "landing", session: by };
  if (s.landingEntry && (s.landingEntry.status === "failed" || !by)) return { kind: "entry", ...s.landingEntry };
  // `session` BR-63: « Mergé » only once its landing's work reads merged; an entry gone otherwise left the queue.
  return by ? { kind: isMergedBy(s, by) ? "landed" : "removed", session: by } : null;
}

// `session` BR-63: a landing's work merged for this session, by its id or by its worktree (an entry registered again).
const isMergedBy = (s: Session, landing: Session) => landing.landingWorks.some((w) => w.step === "merged" && (w.sessionId === s.id || w.worktree === worktreeOf(s.folder)));

// `session` BR-58: a session ended in « Job done » or « Tour terminé ».
const isEnded = (s: Session) => stateOf(s) === "job-done" || stateOf(s) === "turn-ended";

// `session` BR-58: the merged sessions the archive of a merge takes (sessions-live FR-144 with `landing`, workbench FR-51
// without): a landing ended so, and each session it landed whose worktree reads « Mergé » (BR-63: its entry gone and its
// landing's work merged, never one only removed from the queue), each one ended itself, neither archived nor pinned.
export function mergedSessionsOf(sessions: readonly Session[], isPinned: (s: Session) => boolean, landing?: Session): Session[] {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const endedLanding = (s: Session | undefined) => s !== undefined && s.isLanding && isEnded(s);
  const isMerged = (s: Session) => {
    if (s.isLanding) return isEnded(s);
    const by = s.landedBy === null ? undefined : byId.get(s.landedBy);
    return by !== undefined && s.landingEntry === null && endedLanding(by) && isMergedBy(s, by);
  };
  const inScope = (s: Session) => landing === undefined || s.id === landing.id || s.landedBy === landing.id;
  // `session` BR-110: an archive would drop a launched review, one being prepared included.
  const isUnderReview = (s: Session) => s.launchedReview !== null && s.launchedReview.state !== "sent";
  return sessions.filter((s) => inScope(s) && isMerged(s) && isEnded(s) && !isUnderReview(s) && !s.isArchived && !isPinned(s));
}

// sessions-live FR-144, workbench FR-51: the works archived before their landings.
export const mergeArchiveBatchesOf = (merged: readonly Session[]): string[][] => [merged.filter((s) => !s.isLanding).map((s) => s.id), merged.filter((s) => s.isLanding).map((s) => s.id)];

export interface Counts {
  open: number;
  projects: number;
  todo: number;
}

// Global: no filter applies (sessions-live FR-01).
export function countsOf(sessions: Session[]): Counts {
  const open = sessions.filter(isOpen);
  return { open: open.length, projects: new Set(open.map((s) => s.projectId)).size, todo: sessions.filter(isTodo).length };
}

function countByProject(sessions: Session[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const s of sessions) counts.set(s.projectId, (counts.get(s.projectId) ?? 0) + 1);
  return counts;
}

export const openCountByProject = (sessions: Session[]) => countByProject(sessions.filter(isOpen));
// sessions-live FR-238: each project's sessions « à traiter », the badge of its tab.
export const todoCountByProject = (sessions: Session[]) => countByProject(sessions.filter(isTodo));

// sessions-live FR-91: a session's place in its list: its depth under the root, how many children it has there, and how
// many archived children it has, shown or not.
export interface TreeNode {
  depth: number;
  childCount: number;
  archivedCount: number;
}

// A list as trees, depth-first: each session followed by its children (`nodes` gives the depths).
export interface Nested {
  sessions: Session[];
  nodes: Map<string, TreeNode>;
}

interface Tree {
  // The root first, then its children, depth-first.
  rows: Session[];
  // The most urgent state of the root and its children not archived.
  rank: ShownState;
  // sessions-live FR-09: the root or a child not archived is pinned (FR-42).
  isPinned: boolean;
  // sessions-live FR-09: the agents' trees come before the other pinned ones, in FR-103's order.
  agentRank: number;
}

const byArchive = (a: Session, b: Session) => Date.parse(b.archivedAt ?? b.updatedAt) - Date.parse(a.archivedAt ?? a.updatedAt);

// sessions-live FR-91: `list` as trees, a child right under its parent when its parent is in `list`, else a root of its
// own; the archived children of `archived` join their parent, greyed and last, only when `archivedShownIds` holds it (or
// it is itself an archived child shown), so that they otherwise stay in « Archivées » (FR-17); trees ranked as their most
// urgent state, so that no child waiting on the person is buried; the agents' trees first, in FR-103's order, then the
// pinned ones (FR-09).
function treesOf(
  list: Session[],
  archived: Session[],
  pinnedIds: ReadonlySet<string>,
  archivedShownIds: ReadonlySet<string>,
): { trees: Tree[]; archivedCountOf: Map<string, number> } {
  const ids = new Set(list.map((s) => s.id));
  const pool = [...list];
  const pulledIds = new Set<string>();
  for (let isAdded = true; isAdded; ) {
    isAdded = false;
    for (const a of archived) {
      if (ids.has(a.id) || a.parentId === null || !ids.has(a.parentId)) continue;
      if (!archivedShownIds.has(a.parentId) && !pulledIds.has(a.parentId)) continue;
      pulledIds.add(a.id);
      ids.add(a.id);
      pool.push(a);
      isAdded = true;
    }
  }
  const archivedCountOf = new Map<string, number>();
  for (const a of archived) if (a.parentId !== null && ids.has(a.parentId) && !pulledIds.has(a.parentId)) archivedCountOf.set(a.parentId, (archivedCountOf.get(a.parentId) ?? 0) + 1);
  const childrenOf = new Map<string, Session[]>();
  for (const s of pool) if (s.parentId !== null && ids.has(s.parentId)) childrenOf.set(s.parentId, [...(childrenOf.get(s.parentId) ?? []), s]);
  for (const [id, kids] of childrenOf) childrenOf.set(id, [...sortSessions(kids.filter((k) => !k.isArchived)), ...kids.filter((k) => k.isArchived).sort(byArchive)]);
  const visited = new Set<string>();
  const rowsOf = (s: Session): Session[] => {
    visited.add(s.id);
    return [s, ...(childrenOf.get(s.id) ?? []).filter((c) => !visited.has(c.id)).flatMap(rowsOf)];
  };
  const trees = pool.filter((s) => s.parentId === null || !ids.has(s.parentId)).map(rowsOf);
  // A loop of parents (never written by Selo Ops) has no root: its first session becomes one.
  for (const s of pool) if (!visited.has(s.id)) trees.push(rowsOf(s));
  const rankOf = (rows: Session[]) =>
    rows
      .filter((r) => !r.isArchived)
      .map(rankStateOf)
      .reduce((best, state) => (STATE_ORDER[state] < STATE_ORDER[best] ? state : best), rankStateOf(rows[0]!));
  const ranked = trees
    .map((rows) => ({
      rows,
      rank: rankOf(rows),
      isPinned: rows.some((r) => !r.isArchived && isPinned(r, pinnedIds)),
      agentRank: Math.min(...rows.filter((r) => !r.isArchived).map(agentRankOf), AGENT_ORDER.length),
    }))
    .sort(
      (a, b) =>
        a.agentRank - b.agentRank ||
        Number(b.isPinned) - Number(a.isPinned) ||
        STATE_ORDER[a.rank] - STATE_ORDER[b.rank] ||
        Date.parse(b.rows[0]!.updatedAt) - Date.parse(a.rows[0]!.updatedAt),
    );
  return { trees: ranked, archivedCountOf };
}

// `childCount`: the children not archived, the archived ones counted apart (FR-91).
function nestedOf(trees: Tree[], archivedCountOf: Map<string, number>): Nested {
  const nodes = new Map<string, TreeNode>();
  for (const { rows } of trees) {
    for (const [i, s] of rows.entries()) {
      // A tree's rows after its root have their parent earlier in it.
      const parent = i === 0 || s.parentId === null ? undefined : nodes.get(s.parentId);
      nodes.set(s.id, { depth: parent === undefined ? 0 : parent.depth + 1, childCount: 0, archivedCount: archivedCountOf.get(s.id) ?? 0 });
      if (parent !== undefined && !s.isArchived) parent.childCount += 1;
    }
  }
  return { sessions: trees.flatMap((t) => t.rows), nodes };
}

export const nestSessions = (
  list: Session[],
  archived: Session[] = [],
  pinnedIds: ReadonlySet<string> = new Set(),
  archivedShownIds: ReadonlySet<string> = new Set(),
): Nested => {
  const { trees, archivedCountOf } = treesOf(list, archived, pinnedIds, archivedShownIds);
  return nestedOf(trees, archivedCountOf);
};

// sessions-live FR-91: the parents whose sub-sessions (and a landing's worktrees, FR-156) the person folded, remembered in the browser.
// shortcut: ids of sessions gone stay stored (a few bytes each); prune them if the list ever grows large.
export const SUB_SESSIONS_FOLDED_KEY = "selo-ops/sub-sessions-folded";

// sessions-live FR-176: the project blocks the person folded, remembered in the browser.
// shortcut: keys of projects gone stay stored; prune them if the list ever grows large.
export const PROJECTS_FOLDED_KEY = "selo-ops/projects-folded";

// sessions-live FR-91: the rows left once the folded parents hide their children.
export function unfoldedSessions({ sessions, nodes }: Nested, foldedIds: ReadonlySet<string>): Session[] {
  const shown: Session[] = [];
  let hideBelow = Infinity;
  for (const s of sessions) {
    const depth = nodes.get(s.id)?.depth ?? 0;
    if (depth > hideBelow) continue;
    hideBelow = foldedIds.has(s.id) ? depth : Infinity;
    shown.push(s);
  }
  return shown;
}

// sessions-live FR-91: a tree as its card lists it, its archived children left out (they stay in « Archivées », FR-17);
// an archived root (« Archivées » itself) stays.
// shortcut: a live child of an archived child shown then lists on the top card, not as its own card; make it a root if it shows up.
export const withoutArchivedChildren = ({ sessions, nodes }: Nested): Nested => ({
  sessions: sessions.filter((s) => !s.isArchived || (nodes.get(s.id)?.depth ?? 0) === 0),
  nodes,
});

export interface Block extends Nested {
  key: string;
  kind: "project" | "status" | "all";
  // Its sessions not archived: the archived children shown under their parent are not counted (FR-12).
  count: number;
  todoCount: number;
}

const block = (key: string, kind: Block["kind"], trees: Tree[], archivedCountOf: Map<string, number>): Block => {
  const nested = nestedOf(trees, archivedCountOf);
  return { key, kind, ...nested, count: nested.sessions.filter((s) => !s.isArchived).length, todoCount: nested.sessions.filter(isTodo).length };
};

// The open sessions, filtered, sorted and grouped, each child under its parent, with its archived ones when
// `archivedShownIds` holds it (sessions-live FR-91): a tree groups by its root's project and by its rank; the pinned ones first in their group (FR-09).
export function groupSessions(
  sessions: Session[],
  grouping: Grouping,
  filters: Filters,
  projects: Map<string, Project>,
  pinnedIds: ReadonlySet<string> = new Set(),
  archivedShownIds: ReadonlySet<string> = new Set(),
): Block[] {
  const { trees, archivedCountOf } = treesOf(
    sessions.filter((s) => isListed(s) && matches(s, filters, projects)),
    sessions.filter((s) => s.isArchived && matches(s, filters, projects)),
    pinnedIds,
    archivedShownIds,
  );
  if (grouping === "status") {
    return BUCKETS.map((b) => block(b, "status", trees.filter((t) => bucketOf(t.rank) === b), archivedCountOf)).filter((b) => b.sessions.length > 0);
  }
  if (grouping === "project") {
    // `trees` is sorted: a project's first tree is its pinned or most urgent one, and Map keeps that order.
    const byProject = new Map<string, Tree[]>();
    for (const t of trees) byProject.set(t.rows[0]!.projectId, [...(byProject.get(t.rows[0]!.projectId) ?? []), t]);
    return [...byProject].map(([id, list]) => block(id, "project", list, archivedCountOf));
  }
  return trees.length ? [block("all", "all", trees, archivedCountOf)] : [];
}

// sessions-live FR-06, FR-91: the closed sessions not archived, each child under its closed parent.
export const closedSessions = (
  sessions: Session[],
  filters: Filters,
  projects: Map<string, Project>,
  pinnedIds: ReadonlySet<string> = new Set(),
  archivedShownIds: ReadonlySet<string> = new Set(),
): Nested =>
  nestSessions(
    sessions.filter((s) => s.isClosed && !s.isArchived && !isClosedToValidate(s) && matches(s, filters, projects)),
    sessions.filter((s) => s.isArchived && matches(s, filters, projects)),
    pinnedIds,
    archivedShownIds,
  );

// sessions-live FR-17: those `shownIds` holds under their parent aside.
export const archivedSessions = (sessions: Session[], filters: Filters, projects: Map<string, Project>, shownIds: Set<string> = new Set()) =>
  sessions.filter((s) => s.isArchived && !shownIds.has(s.id) && matches(s, filters, projects)).sort(byArchive);

// sessions-live FR-17, `session` BR-64: the older archived sessions not read yet, counted by the projects the filter keeps
// (the search applies once they are read).
export const olderArchivedCount = (older: readonly { projectId: string; count: number }[], filters: Filters) =>
  older.reduce((total, p) => total + (filters.projectIds === null || filters.projectIds.has(p.projectId) ? p.count : 0), 0);

// `session` BR-64: the older archived sessions, read, after the list's, none twice.
export const withOlderArchived = (listed: Session[], older: readonly Session[]) => {
  const ids = new Set(listed.map((s) => s.id));
  return [...listed, ...older.filter((s) => !ids.has(s.id))];
};

const NO_DETAIL = { runs: [], isRunListCut: false, runUsage: null, subagents: [], trail: [], isTrailCut: false, pendingWork: null };

// `session` BR-64: the detail shows the listed row with what only its own read gives (empty until it is read).
export const fullOf = (row: Session, whole: FullSession | undefined): FullSession => ({ ...(whole?.id === row.id ? whole : NO_DETAIL), ...row });

// sessions-live FR-103: a project's agent, its session recorded (null: never launched) and its switch.
export type Agent = components["schemas"]["Agent"];
export type AgentKind = Agent["kind"];

// sessions-live FR-103: the agents' order in a project block.
export const AGENT_ORDER: readonly AgentKind[] = ["bugMonitor", "devAgent", "researcher", "qaTester"];

// The kind of agent a session is, null for any other session.
export const agentKindOfSession = (s: Pick<Session, AgentFlags>): AgentKind | null => (s.isBugMonitor ? "bugMonitor" : s.isDevAgent ? "devAgent" : null);

// Its place in FR-103's order, after every agent for any other session.
export const agentRankOf = (s: Pick<Session, AgentFlags>) => {
  const kind = agentKindOfSession(s);
  return kind === null ? AGENT_ORDER.length : AGENT_ORDER.indexOf(kind);
};

// sessions-live FR-103: the agent a session is, undefined for any other session.
export const agentOf = (s: Pick<Session, "id">, agents: Agent[]) => agents.find((a) => a.sessionId === s.id);
// sessions-live FR-165: an agent as its own row names it, unique on the page.
export const agentKeyOf = (a: Agent) => `${a.kind} ${a.targetId}`;

// sessions-live FR-103: a project block's agents whose session is not among its rows (never launched, forgotten, closed
// or archived), shown in a row of their own so that no agent ever leaves its block; in FR-103's order; the destinations
// « Recherche » and « Recette » are its categories (FR-137), never a row. `sessions` is
// every session, unfiltered: an open agent session a filter or a search hides is hidden like any other, never shown as « Fermé ».
export const agentsMissingFrom = (block: Pick<Block, "key" | "kind">, agents: Agent[], sessions: Session[]) =>
  block.kind !== "project"
    ? []
    : agents
        .filter((a) => a.projectId === block.key && a.kind !== "researcher" && a.kind !== "qaTester" && !sessions.some((s) => s.id === a.sessionId && isOpen(s)))
        .sort((a, b) => AGENT_ORDER.indexOf(a.kind) - AGENT_ORDER.indexOf(b.kind));

// sessions-live FR-110: the version a landing session's landing gave, shown on its row; none while it is planned, and
// none for the session it lands, which reads it in the detail only (FR-105).
export const landedVersionOf = (s: Pick<Session, "isLanding" | "landingVersion">): string | null =>
  s.isLanding && s.landingVersion !== null && !s.landingVersion.isPlanned ? s.landingVersion.version : null;

// sessions-live FR-91: the rows shown as cards, one per tree: each top-level row (a child shown on its own is one) with
// the rows under it.
export function treeCards<T extends Pick<Session, "id">>(rows: readonly T[], depthOf: (id: string) => number): T[][] {
  const cards: T[][] = [];
  for (const r of rows) {
    const last = cards.at(-1);
    if (last === undefined || depthOf(r.id) === 0) cards.push([r]);
    else last.push(r);
  }
  return cards;
}

// sessions-live FR-91: a row's guide lines — whether it is its parent's last child shown, which of its ancestors' lines
// go on past it (`openLevels[k - 1]` for the level k line, k from 1 to its depth less one), and whether a child of it
// shows right under it (its request then in bold).
export interface TreeGuide {
  isLast: boolean;
  openLevels: boolean[];
  hasChildShown: boolean;
}

// The rows as shown, depth-first, folds applied; the lines' depths capped at 3, as the indent is.
export function treeGuides(rows: readonly Pick<Session, "id">[], depthOf: (id: string) => number): Map<string, TreeGuide> {
  const depths = rows.map((r) => Math.min(depthOf(r.id), 3));
  const isLastAt = (i: number) => {
    for (let j = i + 1; j < rows.length; j += 1) {
      if (depths[j]! < depths[i]!) return true;
      if (depths[j] === depths[i]) return false;
    }
    return true;
  };
  // The last row seen at each depth: whether it was its parent's last child.
  const lastAt: boolean[] = [];
  const guides = new Map<string, TreeGuide>();
  rows.forEach((r, i) => {
    const depth = depths[i]!;
    const isLast = isLastAt(i);
    guides.set(r.id, { isLast, openLevels: Array.from({ length: Math.max(depth - 1, 0) }, (_, k) => lastAt[k + 1] === false), hasChildShown: i + 1 < rows.length && depthOf(rows[i + 1]!.id) > depthOf(r.id) });
    lastAt[depth] = isLast;
  });
  return guides;
}
