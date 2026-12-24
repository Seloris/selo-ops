import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import { ConflictError } from "../../shared/errors.js";
import { REVIEW_KINDS, type SessionFile } from "../sessions/sessions.export.js";
import { seloPath } from "./projects.home.js";

// `project` BR-07: a worktree's name, as selo names its entry file; nothing else reaches a path.
export const WORKTREE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
// `session` BR-56: a release train's worktrees, at least two, each once.
export const trainWorktreesSchema = z
  .array(z.string().regex(WORKTREE_NAME))
  .min(2)
  .max(50)
  .refine((names) => new Set(names).size === names.length, "Each worktree once");
const SHA = /^[0-9a-f]{4,40}$/i;

// `project` BR-20: as landing.mjs writes it, `{kind, reason, points}`.
export const entryReviewSchema = z.object({ kind: z.enum(REVIEW_KINDS), reason: z.string().nullable(), points: z.array(z.string()) });
export type EntryReview = z.infer<typeof entryReviewSchema>;

// A landing entry, as the selo plugin's landing.mjs writes it: {git-common-dir}/selo/landings/{worktree}.json.
const entryFileSchema = z.object({
  worktree: z.string().regex(WORKTREE_NAME),
  path: z.string().min(1),
  branch: z.string(),
  baseBranch: z.string(),
  sha: z.string().regex(SHA),
  subject: z.string(),
  body: z.string().nullish(),
  files: z.array(z.string()).nullish(),
  changelog: z.string().nullish(),
  blueprint: z.string().nullish(),
  readyAt: z.string(),
  status: z.enum(["ready", "landing", "failed"]),
  reason: z.string().nullish(),
  // `project` BR-20: the review its work asks and its points, read apart (`reviewOf`): a malformed one holds the entry,
  // never skips it.
  review: z.unknown().optional(),
  // `project` BR-57: its worktree was freed for a test, its branch kept.
  freedAt: z.string().nullish(),
  // The commit the work's own session registered, once a test or a resync rewrote it.
  workSha: z.string().regex(SHA).nullish(),
});

export interface LandingEntryFile {
  worktree: string;
  path: string;
  branch: string;
  baseBranch: string;
  sha: string;
  subject: string;
  body: string;
  files: string[];
  changelog: string | null;
  blueprint: string | null;
  readyAt: string;
  status: "ready" | "landing" | "failed";
  reason: string | null;
  review: EntryReview | null;
  // `project` BR-20: a review present but unreadable or of an unknown kind (« Retenu : review illisible »).
  isReviewUnreadable: boolean;
  freedAt: string | null;
  workSha: string | null;
}

// `project` BR-20: absent or null reads none (a plugin that writes none), present and invalid reads unreadable.
const reviewOf = (raw: unknown): Pick<LandingEntryFile, "review" | "isReviewUnreadable"> => {
  if (raw === undefined || raw === null) return { review: null, isReviewUnreadable: false };
  const parsed = entryReviewSchema.safeParse(raw);
  return parsed.success ? { review: parsed.data, isReviewUnreadable: false } : { review: null, isReviewUnreadable: true };
};

// `project` BR-20: an entry whose review is neither `none` nor validated is « Retenu », an unreadable one too (fail closed);
// `validated` holds the entries' commits validated (`entryKeyOf`), a validation lifting either.
export const isEntryHeld = (e: Pick<LandingEntryFile, "review" | "isReviewUnreadable" | "path" | "sha">, validated: ReadonlySet<string>): boolean =>
  (e.isReviewUnreadable || (e.review !== null && e.review.kind !== "none")) && !validated.has(entryKeyOf(e.path, e.sha));
// `project` BR-55: the worktrees (`pathKey`) whose session has a launched guided review, landed by nobody meanwhile.
export function assertNotInGuidedReview(entries: readonly Pick<LandingEntryFile, "path" | "worktree">[], guidedHolds: ReadonlySet<string>): void {
  const held = entries.find((e) => guidedHolds.has(pathKey(e.path)));
  if (held !== undefined) throw new ConflictError("landing_guided_review", `The work of ${held.worktree} is in a guided review`);
}
// One entry's commit, whatever the spelling of its folder.
export const entryKeyOf = (path: string, sha: string) => `${pathKey(path)}@${sha.toLowerCase()}`;

// `project` BR-17: whether a « landing » entry's landing is no longer at work; `isHeld`: a landing session of Selo Ops
// holding its worktree runs or starts. No grace from the file's write: an entry set « landing » outside a landing (#228)
// would read « Merging… » with nothing at work.
export const isLandingStalled = (entry: Pick<LandingEntryFile, "status">, isHeld: boolean): boolean => entry.status === "landing" && !isHeld;

export interface LandingReader {
  // The entries of a repository, from its git common dir, and the files that could not be read; never written.
  read(gitDir: string): { entries: LandingEntryFile[]; skippedFiles: string[] };
  // `workbench` FR-07: the entry's file deleted, nothing else.
  remove(gitDir: string, worktree: string): void;
  // `project` BR-07: the folders of the worktrees git records for the repository, as `samePath` keys.
  worktrees(gitDir: string): Set<string>;
}

const dirOf = (gitDir: string) => join(gitDir, "selo", "landings");

// `project` BR-12: the French kinds and the English ones.
const ENTRY = /^- (Ajouté|Modifié|Corrigé|Added|Changed|Fixed) — \S/;
// `project` BR-07: the first entry line of the worktree's changelog fragment (one per work; the version and link lookups
// compare one line), read on disk (no git process on the refresh); an absent or unreadable fragment, or one with no entry
// line, gives none; a detached project's in the worktree's own selo home (`project` BR-21).
function fragmentOf(path: string, worktree: string): string | null {
  try {
    return readFileSync(seloPath(path, join(".planning", "changelog.d", `${worktree}.md`)), "utf8").split(/\r?\n/).find((l) => ENTRY.test(l.normalize("NFC"))) ?? null;
  } catch {
    return null;
  }
}

export function createLandingReader(): LandingReader {
  return {
    read: (gitDir) => {
      let files: string[];
      try {
        // Skips the lock folder landing.mjs keeps there.
        files = readdirSync(dirOf(gitDir)).filter((f) => f.endsWith(".json"));
      } catch {
        return { entries: [], skippedFiles: [] };
      }
      const entries: LandingEntryFile[] = [];
      const skippedFiles: string[] = [];
      for (const f of files.sort()) {
        try {
          const file = join(dirOf(gitDir), f);
          const e = entryFileSchema.parse(JSON.parse(readFileSync(file, "utf8")));
          entries.push({ ...e, body: e.body ?? "", files: e.files ?? [], changelog: e.changelog ?? fragmentOf(e.path, e.worktree), blueprint: e.blueprint ?? null, reason: e.reason ?? null, freedAt: e.freedAt ?? null, workSha: e.workSha ?? null, ...reviewOf(e.review) });
        } catch {
          skippedFiles.push(f);
        }
      }
      return { entries, skippedFiles };
    },
    remove: (gitDir, worktree) => {
      if (!WORKTREE_NAME.test(worktree)) throw new Error(`not a worktree name: ${worktree}`);
      rmSync(join(dirOf(gitDir), `${worktree}.json`));
    },
    // git's own record, `{common dir}/worktrees/{id}/gitdir` holding `{worktree}/.git`, read without a git process; the id
    // is not always the folder's name (git suffixes it on a collision), so only the paths count.
    worktrees: (gitDir) => {
      const dir = join(gitDir, "worktrees");
      let ids: string[];
      try {
        ids = readdirSync(dir);
      } catch {
        return new Set();
      }
      const paths = new Set<string>();
      for (const id of ids) {
        try {
          const target = resolve(join(dir, id), readFileSync(join(dir, id, "gitdir"), "utf8").trim());
          paths.add(pathKey(target.replace(/[\\/]\.git$/, "")));
        } catch {
          // A record being written or pruned: that worktree is not known on this read.
        }
      }
      return paths;
    },
  };
}

// `project` BR-07: one folder however it is spelled: forward slashes, no trailing one; on Windows, whose folder names
// ignore case, in lower case (the drive letter included).
export const pathKey = (path: string) => {
  const key = path.replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? key.toLowerCase() : key;
};

const norm = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
// Two shas of one commit, whatever the length git abbreviated either to.
export const sameCommit = (a: string, b: string) => SHA.test(a) && SHA.test(b) && (a.toLowerCase().startsWith(b.toLowerCase()) || b.toLowerCase().startsWith(a.toLowerCase()));

// `session` BR-47: the session that made an entry's work, through the commit it registered itself once Selo Ops updated the
// branch, had it fixed or resynced it (`project` BR-59, BR-61); else the session of the base checkout that committed it, by
// that first commit, which a landing's resync never made.
export const entrySessionOf = (files: SessionFile[], { path, sha, workSha }: Pick<LandingEntryFile, "path" | "sha" | "workSha">): string | null =>
  landedSessionOf(files, path, sha) ?? (workSha === null ? null : landedSessionOf(files, path, workSha)) ?? checkoutSessionOf(files, path, workSha ?? sha);

const SELO_WORKTREE = /\/\.claude\/worktrees\//i;
// The session whose folder is the base checkout of the worktree at `path`, or lies in it outside its worktrees, whose
// commits hold the commit.
function checkoutSessionOf(files: SessionFile[], path: string, sha: string): string | null {
  const [base = "", inside] = norm(path).split(SELO_WORKTREE);
  if (inside === undefined) return null;
  return committingSessionOf(files.filter((f) => (norm(f.root) === base || norm(f.root).startsWith(`${base}/`)) && !SELO_WORKTREE.test(norm(f.root))), sha);
}

// `session` BR-47: the session of the worktree whose commits, any run's, hold the entry's commit; the newest one wins.
export function landedSessionOf(files: SessionFile[], path: string, sha: string): string | null {
  const root = norm(path);
  const found = files
    .filter((f) => {
      const r = norm(f.root);
      return r === root || r.startsWith(`${root}/`);
    })
    .filter((f) => [...f.runs, ...(f.current ? [f.current] : [])].some((run) => (run.commits ?? []).some((c) => sameCommit(c.sha, sha))))
    .sort((a, b) => (b.current?.since ?? "").localeCompare(a.current?.since ?? ""));
  return found[0]?.sessionId ?? null;
}

// `session` BR-47: the session that developed a landing's work, read at its launch: one whose folder is the worktree (or
// lies in it), else one whose commits, any run's, hold the entry's commit; the most recently written wins.
export function developingSessionOf(files: SessionFile[], path: string, sha: string): string | null {
  const root = norm(path);
  return newestOf(files.filter((f) => norm(f.root) === root || norm(f.root).startsWith(`${root}/`))) ?? committingSessionOf(files, sha);
}

const newestOf = (found: SessionFile[]) => found.sort((a, b) => b.writtenAt.localeCompare(a.writtenAt))[0]?.sessionId ?? null;

// The session whose commits, any run's, hold the commit; the most recently written wins.
export function committingSessionOf(files: SessionFile[], sha: string): string | null {
  return newestOf((committersOf(files).get(shaKeyOf(sha)) ?? []).filter((f) => shasOf(f).some((s) => sameCommit(s, sha))));
}

const shasOf = (f: SessionFile) => [...f.runs, ...(f.current ? [f.current] : [])].flatMap((run) => (run.commits ?? []).map((c) => c.sha));
// The shortest sha `SHA` takes: two shas of one commit share it.
const shaKeyOf = (sha: string) => sha.slice(0, 4).toLowerCase();

// The sessions by their commits' first characters, built once per list read: the Journal asks for each changelog line.
const committers = new WeakMap<SessionFile[], Map<string, SessionFile[]>>();
function committersOf(files: SessionFile[]): Map<string, SessionFile[]> {
  let byKey = committers.get(files);
  if (byKey === undefined) {
    byKey = new Map();
    for (const f of files) for (const key of new Set(shasOf(f).map(shaKeyOf))) byKey.set(key, [...(byKey.get(key) ?? []), f]);
    committers.set(files, byKey);
  }
  return byKey;
}

// sessions-live FR-105: the version a landing gives, from the base checkout: the heading of the changelog that holds the
// entry once the landing wrote it, else, planned, the next minor of VERSION (a major is the landing's choice, known once its
// heading is written). Null without an entry's changelog line or a readable version.
// The planned version is only for a landing still live (an entry « Prêt » (`ready`) or `landing`): a failed or dropped one whose line
// never reached the base shows none.
export interface LandingBase {
  lines: string[];
  version: string | null;
}

// The base checkout's changelog and VERSION, read once per list by the caller; a detached project's under its selo home.
export function readLandingBase(mainRoot: string): LandingBase {
  const read = (file: string) => {
    try {
      return readFileSync(seloPath(mainRoot, file), "utf8");
    } catch {
      return "";
    }
  };
  return landingBaseOf(read(join(".planning", "changelog.md")), read("VERSION"));
}
export function landingBaseOf(changelog: string, version: string): LandingBase {
  const current = /^(\d+)\.(\d+)$/.exec(version.trim());
  return { lines: changelog.split(/\r?\n/), version: current ? `${current[1]}.${Number(current[2]) + 1}` : null };
}

export function landingVersionOf(base: LandingBase, changelog: string | null, isLive: boolean): { version: string; isPlanned: boolean } | null {
  const wanted = changelog?.trim().replace(/^- /, "");
  if (wanted === undefined || wanted === "") return null;
  // The whole line, with or without its « - »; a line above the first heading is the intro's.
  const first = base.lines.findIndex((l) => l.startsWith("## "));
  const at = first < 0 ? -1 : base.lines.findIndex((l, n) => n > first && l.trim().replace(/^- /, "") === wanted);
  const heading = at < 0 ? null : /^## (\d+\.\d+) — /.exec(base.lines.slice(0, at).reverse().find((l) => l.startsWith("## ")) ?? "");
  if (heading?.[1] !== undefined) return { version: heading[1], isPlanned: false };
  return isLive && base.version !== null ? { version: base.version, isPlanned: true } : null;
}

export interface Idea {
  scope: string | null;
  date: string;
  title: string | null;
  text: string;
}

const SECTION = /^##\s+(.+?)\s*$/;
const ITEM = /^-\s+(\d{4}-\d{2}-\d{2})\s+[—–-]\s+(.*)$/;
const BOLD = /^\*\*(.+?)(?::\*\*|\*\*:)\s*(.*)$/;
const PLAIN = /^([^:]+):\s*(.*)$/;

// `project` BR-08: one scope per `## {scope}` section, one idea per `- {date} — **{title}:** {text}` line, read too with
// `-` in place of `—` and with no bold; each with its line's index, for the conversion that removes it (`todo` BR-05).
export function ideaLinesOf(markdown: string): { idea: Idea; index: number }[] {
  let scope: string | null = null;
  const ideas: { idea: Idea; index: number }[] = [];
  markdown.split(/\r?\n/).forEach((line, index) => {
    const section = SECTION.exec(line);
    if (section?.[1] !== undefined) {
      scope = section[1];
      return;
    }
    const item = ITEM.exec(line);
    if (item?.[1] === undefined || item[2] === undefined) return;
    const rest = item[2].trim();
    const titled = BOLD.exec(rest) ?? PLAIN.exec(rest);
    ideas.push({
      index,
      idea:
        titled?.[1] !== undefined && titled[2] !== undefined
          ? { scope, date: item[1], title: titled[1].trim(), text: titled[2].trim() }
          : { scope, date: item[1], title: null, text: rest },
    });
  });
  return ideas;
}

export const parseIdeas = (markdown: string): Idea[] => ideaLinesOf(markdown).map((l) => l.idea);

// `project` BR-08: the line appended at the end of its scope's section, the section added at the bottom when absent, the
// rest of the file and its line endings kept.
export function withIdea(markdown: string, scope: string, line: string): string {
  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  const lines = markdown === "" ? ["# Ideas", ""] : markdown.split(/\r?\n/);
  const start = lines.findIndex((l) => SECTION.exec(l)?.[1] === scope);
  if (start < 0) {
    while (lines.length > 0 && lines[lines.length - 1]?.trim() === "") lines.pop();
    return [...lines, "", `## ${scope}`, "", line, ""].join(eol);
  }
  const next = lines.findIndex((l, n) => n > start && SECTION.test(l));
  let at = next < 0 ? lines.length : next;
  while (at > start + 1 && lines[at - 1]?.trim() === "") at--;
  lines.splice(at, 0, ...(at === start + 1 ? ["", line] : [line]));
  return lines.join(eol);
}
