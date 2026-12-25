import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { AppError, ConflictError, NotFoundError, ValidationError } from "../../shared/errors.js";
import type { FolderOpener } from "../bugs/bugs.opener.js";
import { developingSessionOf, entrySessionOf, parseIdeas, pathKey, type LandingReader } from "./projects.landings.js";
import type { ExportBlueprint, ExportSheet, OpsExportReader, ProjectFile, SessionFile } from "../sessions/sessions.export.js";
import { baseBranchOf, MANIFEST_FILE } from "./projects.manifest.js";
import { headBranch } from "./projects.home.js";
import type { LandedReader } from "./projects.landed.js";
import type { CheckoutReader, PlanningReader } from "./projects.planning.js";
import type { SlotReader } from "./projects.slots.js";
import type { AutoCleanup, Blueprint, BlueprintDetail, Idea, LandingEntry, Mockup, Project, ProjectSlot, ProjectFileResponse, ProjectsResponse, SpecSheet } from "./projects.schema.js";

export const IDEAS_FILE = ".planning/ideas.md";
export const DEBT_FILE = ".planning/technical-debt.md";
export const CHANGELOG_FILE = ".planning/changelog.md";

const norm = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
const lastSegment = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() ?? path;
export const mainRootOf = (repo: string) => repo.replace(/\/\.git\/?$/i, "");
// As the export names its files after a root.
export const keyOf = (root: string) => root.replace(/[^A-Za-z0-9]/g, "-");
// One item per top-level bullet: the files' headers are prose.
const countItems = (text: string | null) => (text === null ? 0 : (text.match(/^- /gm) ?? []).length);

interface Checkouts {
  base: ProjectFile;
  worktrees: ProjectFile[];
}

const isBase = (f: ProjectFile) => f.repo != null && norm(f.root) === norm(mainRootOf(f.repo));
// `project` BR-58: a test changes the main checkout's branch with no session there to export it: read from its HEAD.
const withLiveBranch = (f: ProjectFile): ProjectFile => (isBase(f) ? { ...f, branch: headBranch(f.root) ?? f.branch ?? null } : f);
const sameRepo = (a: ProjectFile, b: ProjectFile) => a.repo != null && b.repo != null && norm(a.repo) === norm(b.repo);

// `project` BR-01: the base checkout is the folder whose repository is its own; another file of that repository is a
// worktree when it is on another branch (git never checks one branch out twice) and no checkout of its branch holds its
// folder; a folder inside a checkout, on its branch (a project nested in a bigger repository), stands as a project of its own.
function groupCheckouts(files: ProjectFile[]): Checkouts[] {
  // Exported on the branch its checkout was on before a test: told from a worktree by the `.git` a worktree has.
  const isNested = (f: ProjectFile) =>
    files.some((g) => g !== f && sameRepo(f, g) && norm(f.root).startsWith(`${norm(g.root)}/`) && (g.branch === f.branch || (isBase(g) && !norm(f.root).includes("/.claude/worktrees/") && existsSync(join(g.root, ".git")) && existsSync(f.root) && !existsSync(join(f.root, ".git")))));
  const bases = files.filter(isBase);
  // Once per file: read many times in one request, and the folders are looked at.
  const baseOf = new Map(files.map((f) => [f, bases.find((b) => b !== f && sameRepo(b, f) && b.branch !== f.branch && !isNested(f))]));
  return files
    .filter((f) => baseOf.get(f) === undefined)
    .map((base) => ({ base, worktrees: files.filter((f) => baseOf.get(f) === base) }));
}

// `project` BR-15: the base checkout's manifest, read on each request, the export's copy only when it cannot be read.
const baseBranchIn = (base: ProjectFile, read: CheckoutReader) => baseBranchOf(read(MANIFEST_FILE)) ?? base.baseBranch ?? null;

// `project` BR-04: a folder with no sheet nor blueprint read, and no manifest read cleanly, is no project of Selo Ops:
// listed nowhere, its sessions shown on Sessions live alone.
const hasPlanningOf = (f: ProjectFile) => f.sheets.length > 0 || f.blueprints.length > 0 || (f.manifest != null && f.error == null);

// The open blueprints whose header or delta names the sheet, a worktree's own included (`project` BR-01).
const touching = (s: ExportSheet, blueprints: Blueprint[]) => {
  const key = s.component ? `${s.component}/${s.slug}` : s.slug;
  return blueprints
    .filter((b) => b.state !== "done" && b.state !== "legacy" && b.touchedSheets.includes(key))
    .map((b) => b.name);
};

const STUB_LINE = /^Status: to bootstrap\s*$/m;
// A defined question, as selo's spec-check reads it: the `Retired:` line names ids without the bold.
const QUESTION = /^\s*-\s+\*\*Q-\d+\*\*/gm;

const toSheet = (s: ExportSheet, blueprints: Blueprint[], text: string | null): SpecSheet => ({
  kind: s.kind,
  slug: s.slug,
  component: s.component ?? null,
  file: s.file,
  title: s.title,
  route: s.route ?? null,
  isStub: text !== null && STUB_LINE.test(text),
  frCount: s.ids.fr,
  brCount: s.ids.br,
  questionCount: text?.match(QUESTION)?.length ?? 0,
  nextFr: s.ids.next.fr,
  nextBr: s.ids.next.br,
  lastCommit: s.lastCommit ?? null,
  openBlueprints: touching(s, blueprints),
});

function toBlueprint(b: ExportBlueprint, worktreeBranch: string | null, sessionIds: string[]): Blueprint {
  const countOp = (op: string) => b.delta.filter((d) => d.op === op).length;
  return {
    name: b.name,
    file: b.file,
    title: b.title,
    sheets: b.sheets,
    components: b.components,
    state: b.state,
    touchedSheets: [...new Set([...b.sheets, ...b.delta.map((d) => d.sheet)])],
    delta: { added: countOp("+"), changed: countOp("~"), removed: countOp("-") },
    // `project` BR-03.
    stages: b.state === "legacy" ? [] : b.stages.map((s) => ({ number: s.number, component: s.component, commit: s.commit, sha: s.sha ?? null, isDone: s.done })),
    isReviewDone: b.progress.reviewDone,
    isSpecMerged: b.progress.specMerged,
    nextPrompt: b.next?.prompt ?? null,
    sessionIds,
    worktreeBranch,
    modifiedAt: b.modifiedAt ?? null,
  };
}

// `project` BR-01: the base checkout's blueprints, then those a worktree alone holds, with its branch.
function blueprintsOf({ base, worktrees }: Checkouts): { b: ExportBlueprint; branch: string | null }[] {
  const baseNames = new Set(base.blueprints.map((b) => b.name));
  const worktreeOnly = worktrees.flatMap((w) => w.blueprints.filter((b) => !baseNames.has(b.name)).map((b) => ({ b, branch: w.branch ?? null })));
  // Two worktrees holding the same new blueprint: the first one listed wins.
  return [...base.blueprints.map((b) => ({ b, branch: null })), ...worktreeOnly].filter(({ b }, i, all) => all.findIndex((x) => x.b.name === b.name) === i);
}

// sessions-live FR-50: the base checkout's validated mockups no commit holds yet, then a worktree's validated ones,
// committed or not, while the base checkout holds no file of that name: selo commits a mockup drawn in a worktree at
// once, and only its landing brings the file to the base branch (`project` BR-01). The first worktree holding one wins.
function mockupsOf({ base, worktrees }: Checkouts): Mockup[] {
  const baseFiles = new Set(base.mockups.map((m) => m.file));
  const fromBase = base.mockups.filter((m) => m.validated && !m.committed).map((m) => ({ file: m.file, title: m.title, worktreeBranch: null }));
  const fromWorktree = (w: ProjectFile) =>
    w.mockups.filter((m) => m.validated && !baseFiles.has(m.file)).map((m) => ({ file: m.file, title: m.title, worktreeBranch: w.branch ?? null }));
  const all = [...fromBase, ...worktrees.flatMap(fromWorktree)];
  return all.filter((m, i) => all.findIndex((x) => x.file === m.file) === i).sort((a, b) => b.file.localeCompare(a.file));
}

// Where each readable file of a project lives: the export's files, a worktree-only blueprint in its worktree.
function filesOf({ base, worktrees }: Checkouts): Map<string, string> {
  const files = new Map<string, string>();
  // As the list does, the first worktree holding a blueprint is the one read.
  for (const w of worktrees) for (const b of w.blueprints) if (!files.has(b.file)) files.set(b.file, w.root);
  for (const item of [...base.sheets, ...base.blueprints]) files.set(item.file, base.root);
  files.set(IDEAS_FILE, base.root);
  files.set(DEBT_FILE, base.root);
  files.set(CHANGELOG_FILE, base.root);
  return files;
}

// `project` BR-05: the runs of the repository's slots, those of its own checkouts only (a nested project shares the repository).
function slotsOf({ base, worktrees }: Checkouts, slots: SlotReader): ProjectSlot[] {
  if (base.repo == null) return [];
  const checkouts = [base, ...worktrees];
  return slots
    .read(base.repo)
    .flatMap(({ slot, root, startedAt, isRunning, components }) => {
      const checkout = checkouts.find((c) => norm(c.root) === norm(root));
      return checkout === undefined ? [] : [{ number: slot, root, branch: checkout.branch ?? null, startedAt, isRunning, components }];
    })
    .sort((a, b) => a.number - b.number);
}

// An entry as the projects read it; the land service adds whether its landing was launched (`session` BR-49), whether it
// stalled (`project` BR-17), whether its review or a launched guided one holds it (`project` BR-20, BR-55), its migrations and its test (BR-56, BR-63).
export type ReadEntry = Omit<LandingEntry, "isLaunched" | "stall" | "isHeld" | "isInGuidedReview" | "migrations" | "test">;
export interface ReadLandings {
  entries: ReadEntry[];
  skippedFiles: string[];
}

// `project` BR-07: the repository's entries, each orphan when git records no worktree at its folder, whatever the export
// lists, unless that worktree was freed for a test (BR-57); newest first.
function landingsOf({ base }: Checkouts, landings: LandingReader, files: SessionFile[]): ReadLandings {
  if (base.repo == null) return { entries: [], skippedFiles: [] };
  const recorded = landings.worktrees(base.repo);
  const { entries, skippedFiles } = landings.read(base.repo);
  return {
    entries: entries
      .map((e): ReadEntry => ({ ...e, isOrphan: e.freedAt === null && !recorded.has(pathKey(resolve(e.path))), sessionId: entrySessionOf(files, e) }))
      .sort((a, b) => b.readyAt.localeCompare(a.readyAt)),
    skippedFiles,
  };
}

function toProject(checkouts: Checkouts, liveSessions: SessionFile[], planning: PlanningReader, slots: SlotReader, landings: ReadEntry[], autoCleanup: AutoCleanup | null): Project {
  const { base, worktrees } = checkouts;
  const roots = new Set([base, ...worktrees].map((f) => norm(f.root)));
  const sessions = liveSessions.filter((s) => roots.has(norm(s.root)));
  const sessionsOn = (name: string) => sessions.filter((s) => s.current?.blueprint === name).map((s) => s.sessionId);
  const read = planning.at(base.root);
  const blueprints = blueprintsOf(checkouts)
    .sort((x, y) => y.b.name.localeCompare(x.b.name))
    .map(({ b, branch }) => toBlueprint(b, branch, sessionsOn(b.name)));
  return {
    id: keyOf(base.root),
    name: base.manifest?.name ?? lastSegment(base.root),
    root: base.root,
    branch: base.branch ?? null,
    baseBranch: baseBranchIn(base, read),
    seloVersion: base.manifest?.selo ?? null,
    feedVersion: base.selo ?? null,
    changedCount: base.changedCount ?? null,
    unpushedCount: base.unpushedCount ?? null,
    error: base.error ?? null,
    worktrees: worktrees.map((w) => ({ root: w.root, branch: w.branch ?? null, aheadCount: w.aheadCount ?? null, changedCount: w.changedCount ?? null })),
    sheets: base.sheets.map((s) => toSheet(s, blueprints, read(s.file))),
    blueprints,
    mockups: mockupsOf(checkouts),
    ideaCount: countItems(read(IDEAS_FILE)),
    debtCount: countItems(read(DEBT_FILE)),
    landingCount: landings.length,
    landingReadyCount: landings.filter((e) => e.status === "ready" && !e.isOrphan).length,
    sessionIds: sessions.map((s) => s.sessionId),
    slots: slotsOf(checkouts, slots),
    autoCleanup,
  };
}

export interface QuestionTarget {
  kind: "blueprint" | "sheet" | "specs" | "project";
  // The checkout the run reads.
  root: string;
}

export interface LaunchTarget {
  // The project's name, as the list gives it.
  name: string;
  // The checkout the session starts in, as the export spells it.
  root: string;
}

export function createProjectService({
  opsExport,
  planning,
  slots,
  landings,
  folderOpener,
  lastAutoCleanup,
  landed,
}: {
  opsExport: OpsExportReader;
  planning: PlanningReader;
  slots: SlotReader;
  landings: LandingReader;
  // `workbench` FR-06: the system's file explorer in the server, a fake in the tests and the demo.
  folderOpener: FolderOpener;
  // `project` BR-18: the last pass of the cleanup that removed worktrees, run by the server alone.
  lastAutoCleanup: (id: string) => AutoCleanup | null;
  // `project` BR-64.
  landed: Pick<LandedReader, "changelog">;
}) {
  // One read per turn of the event loop: a request asks for it many times, each reading every checkout's HEAD.
  let read: ReturnType<typeof readCheckouts> | null = null;
  const checkoutsOf = () => {
    if (read === null) {
      read = readCheckouts();
      setImmediate(() => (read = null));
    }
    return read;
  };
  const readCheckouts = () => {
    const { projects, sessions } = opsExport.read();
    return { groups: groupCheckouts(projects.map(withLiveBranch)).filter((g) => hasPlanningOf(g.base)), live: sessions.filter((s) => s.status === "live"), sessions };
  };
  const groupOf = (id: string) => {
    const read = checkoutsOf();
    const group = read.groups.find((g) => keyOf(g.base.root) === id);
    if (group === undefined) throw new NotFoundError("Project", id);
    return { group, sessions: read.sessions };
  };
  const landingsFor = (id: string) => {
    const { group, sessions } = groupOf(id);
    return { group, ...landingsOf(group, landings, sessions) };
  };
  // Only a worktree an entry names, never a path of the request.
  const entryOf = (id: string, worktree: string) => {
    const { group, entries } = landingsFor(id);
    const entry = entries.find((e) => e.worktree === worktree);
    if (entry === undefined) throw new NotFoundError("Landing entry", worktree);
    return { group, entry };
  };
  // The project whose deepest checkout holds each folder, null when none does; the export read once.
  const holdersOf = (folders: string[]): (string | null)[] => {
    const { groups } = checkoutsOf();
    return folders.map((folder) => {
      const f = norm(folder);
      let best: { id: string; length: number } | null = null;
      for (const g of groups) {
        for (const c of [g.base, ...g.worktrees]) {
          const r = norm(c.root);
          if ((f === r || f.startsWith(`${r}/`)) && (best === null || r.length > best.length)) best = { id: keyOf(g.base.root), length: r.length };
        }
      }
      return best?.id ?? null;
    });
  };
  return {
    list: (): ProjectsResponse => {
      const { groups, live, sessions } = checkoutsOf();
      const projects = groups.map((g) => toProject(g, live, planning, slots, landingsOf(g, landings, sessions).entries, lastAutoCleanup(keyOf(g.base.root))));
      return { projects: projects.sort((a, b) => a.name.localeCompare(b.name)) };
    },
    // What the list leaves out of a blueprint: the one it names, in the same checkout.
    blueprint: (id: string, name: string): BlueprintDetail => {
      const found = blueprintsOf(groupOf(id).group).find(({ b }) => b.name === name);
      if (found === undefined) throw new NotFoundError("Blueprint", name);
      return { name, delta: found.b.delta, decisions: found.b.decisions ?? [] };
    },
    // Only a file the export lists for the project, or its ideas, debt or changelog: never any path of the disk.
    readFile: async (id: string, path: string): Promise<ProjectFileResponse> => {
      const group = checkoutsOf().groups.find((g) => keyOf(g.base.root) === id);
      if (group === undefined) throw new NotFoundError("Project", id);
      const root = filesOf(group).get(path);
      const landedText = root === undefined || path !== CHANGELOG_FILE ? undefined : await landed.changelog(root);
      const text = root === undefined ? null : landedText === undefined ? planning.read(root, path) : landedText;
      if (text === null) throw new NotFoundError("File", path);
      return { path, text };
    },
    // `question` BR-01: a blueprint or a sheet the export lists for the project, in the checkout holding its file; `path`
    // null: the whole project, in its base checkout.
    questionTarget: (id: string, path: string | null, isSpecs = false): QuestionTarget => {
      const group = checkoutsOf().groups.find((g) => keyOf(g.base.root) === id);
      if (group === undefined) throw new NotFoundError("Project", id);
      if (path === null) return { kind: isSpecs ? "specs" : "project", root: group.base.root };
      if (group.base.sheets.some((s) => s.file === path)) return { kind: "sheet", root: group.base.root };
      const root = filesOf(group).get(path);
      const isBlueprint = [group.base, ...group.worktrees].some((c) => c.blueprints.some((b) => b.file === path));
      if (root === undefined || !isBlueprint) throw new NotFoundError("File", path);
      return { kind: "blueprint", root };
    },
    // `session` BR-24: the project's base checkout or one of its worktrees, as the export lists them, never another folder.
    launchTarget: (id: string, folder: string): LaunchTarget => {
      const group = checkoutsOf().groups.find((g) => keyOf(g.base.root) === id);
      if (group === undefined) throw new NotFoundError("Project", id);
      const checkout = [group.base, ...group.worktrees].find((c) => norm(c.root) === norm(folder));
      // `project` BR-57: a worktree freed for its test, which the launch makes again (`launches`).
      const freed = checkout === undefined && group.base.repo != null ? landings.read(group.base.repo).entries.find((e) => e.freedAt !== null && pathKey(e.path) === pathKey(folder)) : undefined;
      const root = checkout?.root ?? freed?.path;
      if (root === undefined) throw new ValidationError({ "body.folder": ["Not a checkout nor a worktree of the project"] });
      return { name: group.base.manifest?.name ?? lastSegment(group.base.root), root };
    },
    // `session` BR-43: whether a session's folder lies in the project: the deepest checkout holding it is the project's
    // base checkout or one of its worktrees (a project nested in another's folder is its own).
    holdsCheckout: (id: string, folder: string): boolean => holdersOf([folder])[0] === id,
    // sessions-live FR-103: the project holding each folder, in one read of the export.
    projectIdsHolding: holdersOf,
    // `workbench` FR-02: the project's landing entries.
    landings: (id: string): ReadLandings => {
      const { entries, skippedFiles } = landingsFor(id);
      return { entries, skippedFiles };
    },
    // `session` BR-47: one entry, by the worktree it names.
    landingEntry: (id: string, worktree: string): ReadEntry => entryOf(id, worktree).entry,
    // `session` BR-47: the session that developed an entry's work, whatever its project, at the landing's launch.
    developingSession: (entry: { path: string; sha: string }): string | null => developingSessionOf(checkoutsOf().sessions, entry.path, entry.sha),
    // `workbench` FR-07: the entry's file only, the worktree and its branch kept.
    removeLanding: (id: string, worktree: string): void => {
      const { group } = entryOf(id, worktree);
      try {
        landings.remove(group.base.repo ?? "", worktree);
      } catch (error) {
        throw new AppError(500, "landing_remove_failed", error instanceof Error ? error.message : String(error));
      }
    },
    // `workbench` FR-06: the entry's worktree folder; the entry's path is the file's
    // word, so only a folder git records as that worktree is opened: Explorer would run a file with its handler.
    openWorktree: async (id: string, worktree: string): Promise<void> => {
      const { entry } = entryOf(id, worktree);
      // Resolved: a path written with forward slashes would make Explorer open its default folder instead.
      const folder = resolve(entry.path);
      if (entry.isOrphan) throw new ConflictError("worktree_not_recorded", `git records no worktree at ${folder}`);
      // git keeps a worktree's record a while after its folder is deleted.
      let isFolder = false;
      try {
        isFolder = statSync(folder).isDirectory();
      } catch {
        // Gone, or out of reach: no folder to open either way.
      }
      if (!isFolder) throw new ConflictError("worktree_folder_missing", `${folder} is not a folder`);
      try {
        await folderOpener(folder);
      } catch (error) {
        throw new AppError(502, "worktree_open_failed", error instanceof Error ? error.message : String(error));
      }
    },
    // `project` BR-08: read here; written only by the conversion of an idea (`todo` BR-05).
    ideas: (id: string): Idea[] => parseIdeas(planning.read(groupOf(id).group.base.root, IDEAS_FILE) ?? ""),
    // Every project's id and own checkout, in one read, without what the list adds.
    ids: (): string[] => checkoutsOf().groups.map((g) => keyOf(g.base.root)),
    roots: (): string[] => checkoutsOf().groups.map((g) => g.base.root),
    // `dev-agent` BR-01: the project's own checkout.
    rootOf: (id: string): string => {
      const group = checkoutsOf().groups.find((g) => keyOf(g.base.root) === id);
      if (group === undefined) throw new NotFoundError("Project", id);
      return group.base.root;
    },
    // `workbench` FR-26, `project` BR-15: the base checkout and its base branch, null when neither its manifest nor the export gives one.
    baseOf: (id: string): { root: string; baseBranch: string | null } => {
      const { base } = groupOf(id).group;
      return { root: base.root, baseBranch: baseBranchIn(base, planning.at(base.root)) };
    },
    // stats FR-12: the folders of every listed project's worktrees, as the export lists them.
    worktreeRoots: (): string[] => checkoutsOf().groups.flatMap((g) => g.worktrees.map((w) => w.root)),
    // `project` BR-30: whether a listed project's checkout lies in that repository (its git common dir).
    isRepoListed: (repo: string): boolean => checkoutsOf().groups.some((g) => [g.base, ...g.worktrees].some((c) => c.repo != null && norm(c.repo) === norm(repo))),
    // `bug-monitor` BR-01: the project one of whose checkouts is this folder, null when the export lists none.
    projectIdOf: (folder: string): string | null => {
      const group = checkoutsOf().groups.find((g) => [g.base, ...g.worktrees].some((c) => norm(c.root) === norm(folder)));
      return group === undefined ? null : keyOf(group.base.root);
    },
  };
}

export type ProjectService = ReturnType<typeof createProjectService>;
