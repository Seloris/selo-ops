import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { BusinessRuleError, ConflictError, NotFoundError } from "../../shared/errors.js";
import type { Clock } from "../../shared/clock.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import type { Filing, Note, NoteSave, NoteSummary, Vault } from "./life.schema.js";

export const VAULT_KEY = "lifeVault";
const SYNC_KEY = "lifeVaultSync";
// `life` BR-04: the Areas' folders, Obsidian's PARA layout.
const AREAS_DIR = "Areas";

interface VaultSetting {
  path: string;
  // The demo's vault: no remote, never synced.
  isDemo?: boolean;
}
interface SyncState {
  state: "saved" | "failed" | "conflict";
  at: string | null;
  error: string | null;
}

// What a note's folder maps to: the Areas and projects by name.
export interface Catalog {
  areas: { id: number; name: string }[];
  projects: { id: number; areaId: number; name: string }[];
}

// `life` BR-04: a name Windows can hold as a file or folder name, and that a `[[…]]` link can cite.
// eslint-disable-next-line no-control-regex -- Windows refuses control characters in a file name
const FORBIDDEN = /[<>:"/\\|?*#^[\]\u0000-\u001f]/;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
export const isValidName = (name: string): boolean => name.length > 0 && name.length <= 120 && !FORBIDDEN.test(name) && !RESERVED.test(name) && !/[. ]$/.test(name) && !name.startsWith(".");

// `life` BR-06: only markdown files outside dot folders are ever staged.
const MD_PATHSPEC = [":(glob)**/*.md", ":(exclude,glob)**/.*/**"];
// `life` BR-07: `[[Titre]]`, `[[Titre#section]]`, `[[Titre|texte]]`.
const LINK = /\[\[([^\]|#\n]+)(#[^\]|\n]*)?(\|[^\]\n]*)?\]\]/g;
const key = (title: string) => title.trim().toLowerCase();
export const linkTargetsOf = (text: string): string[] => [...text.matchAll(LINK)].map((m) => key(m[1] ?? ""));

const versionOf = (content: Buffer | string) => createHash("sha256").update(content).digest("hex").slice(0, 16);
const toPosix = (rel: string) => rel.split(sep).join("/");
const titleOf = (rel: string) => basename(rel).slice(0, -".md".length);

interface GitResult {
  isOk: boolean;
  out: string;
  err: string;
}

// No shell, no prompt for credentials (a sync never hangs on one), no fsmonitor hook.
const git = (cwd: string, args: string[]): Promise<GitResult> =>
  new Promise((done) => {
    execFile(
      "git",
      ["-c", "core.fsmonitor=false", "-c", "core.quotepath=off", "--no-pager", ...args],
      { cwd, timeout: 60_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true, encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
      (error, stdout, stderr) => done({ isOk: error === null, out: stdout, err: (stderr.trim() || error?.message) ?? "" }),
    );
  });

const lastLineOf = (text: string) => (text.trim().split(/\r?\n/).at(-1) ?? "").slice(0, 300);

// A rename Windows refuses while a program (Obsidian) holds the folder: refused, the database left as it was.
function moveOrRefuse(from: string, to: string) {
  try {
    renameSync(from, to);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EPERM" || code === "EBUSY" || code === "EACCES") throw new ConflictError("folder_busy", `${from} is in use: close the program holding it, then try again`);
    throw error;
  }
}

// Empty folders under `dir`, then `dir` itself if empty; a folder still holding a file stays.
function removeEmpty(dir: string) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) if (entry.isDirectory()) removeEmpty(join(dir, entry.name));
  if (readdirSync(dir).length === 0) rmdirSync(dir);
}

export function createVault({ appSettings, catalog, clock }: { appSettings: Pick<AppSettingsRepository, "read" | "write">; catalog: () => Promise<Catalog>; clock: Clock }) {
  // Every write of the vault, the sync's rebase included, one at a time.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => undefined);
    return next;
  };

  const setting = async (): Promise<VaultSetting | null> => {
    const value = await appSettings.read(VAULT_KEY);
    return typeof value === "object" && value !== null && typeof (value as VaultSetting).path === "string" ? (value as VaultSetting) : null;
  };
  const root = async (): Promise<string> => {
    const vault = await setting();
    if (vault === null) throw new ConflictError("vault_not_set", "No vault folder is set");
    return vault.path;
  };
  const setSync = (state: SyncState) => appSettings.write(SYNC_KEY, state);

  // `life` BR-05: read from the folder on each read; dot folders (`.git`, `.obsidian`) and links never walked.
  // shortcut: a walk per read holds for a vault of a few thousand notes; an index if it slows.
  function walk(dir: string, rel = ""): string[] {
    const found: string[] = [];
    for (const entry of readdirSync(join(dir, rel), { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const child = rel === "" ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) found.push(...walk(dir, child));
      else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) found.push(child);
    }
    return found;
  }

  // `life` BR-04: `Areas/{Area}/` an Area's, `Areas/{Area}/{Projet}/` a project's, anything else none.
  const filingOf = (rel: string, { areas, projects }: Catalog): Filing => {
    const segments = rel.split("/");
    if (segments[0] !== AREAS_DIR || segments.length < 3 || segments.length > 4) return null;
    const area = areas.find((a) => key(a.name) === key(segments[1] ?? ""));
    if (area === undefined) return null;
    if (segments.length === 3) return { kind: "area", id: area.id };
    const project = projects.find((p) => p.areaId === area.id && key(p.name) === key(segments[2] ?? ""));
    return project === undefined ? null : { kind: "project", id: project.id };
  };

  const folderOfFiling = (filing: Filing, { areas, projects }: Catalog): string => {
    if (filing === null) return "";
    const project = filing.kind === "project" ? projects.find((p) => p.id === filing.id) : undefined;
    const area = areas.find((a) => a.id === (filing.kind === "area" ? filing.id : project?.areaId));
    if (area === undefined || (filing.kind === "project" && project === undefined)) throw new NotFoundError(filing.kind === "area" ? "Area" : "Project", filing.id);
    return project === undefined ? `${AREAS_DIR}/${area.name}` : `${AREAS_DIR}/${area.name}/${project.name}`;
  };

  // A note's path from a request: inside the vault, a markdown file outside dot folders, a regular file.
  const resolveNote = (dir: string, path: string): string => {
    const rel = relative(dir, resolve(dir, path));
    const posix = toPosix(rel);
    const isInside = rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
    if (!isInside || !posix.toLowerCase().endsWith(".md") || posix.split("/").some((s) => s.startsWith("."))) throw new NotFoundError("Note", path);
    const stat = lstatSync(join(dir, rel), { throwIfNoEntry: false });
    if (stat?.isFile() !== true) throw new NotFoundError("Note", path);
    // A junction or a linked folder inside the vault must not reach outside it.
    const real = relative(realpathSync(dir), realpathSync(join(dir, rel)));
    if (real.startsWith("..") || isAbsolute(real)) throw new NotFoundError("Note", path);
    return posix;
  };

  const summaryOf = (dir: string, rel: string, names: Catalog): NoteSummary => ({
    path: rel,
    title: titleOf(rel),
    filing: filingOf(rel, names),
    modifiedAt: statSync(join(dir, rel)).mtime.toISOString(),
  });

  const readNote = async (dir: string, rel: string): Promise<Note> => {
    const names = await catalog();
    const content = readFileSync(join(dir, rel));
    const own = key(titleOf(rel));
    const backlinks = walk(dir)
      .filter((other) => other !== rel && linkTargetsOf(readFileSync(join(dir, other), "utf8")).includes(own))
      .map((other) => ({ path: other, title: titleOf(other) }));
    return { ...summaryOf(dir, rel, names), text: content.toString("utf8"), version: versionOf(content), absolutePath: join(dir, rel), backlinks };
  };

  // `life` BR-04: a title Windows can hold, unique in the vault, case ignored (but the note's own).
  const assertTitle = (dir: string, title: string, ownRel: string | null) => {
    if (!isValidName(title)) throw new BusinessRuleError("invalid_title", `${title} cannot be a file name`);
    if (walk(dir).some((rel) => rel !== ownRel && key(titleOf(rel)) === key(title))) throw new ConflictError("title_taken", `A note is already titled ${title}`);
  };

  const failed = (result: GitResult) => setSync({ state: "failed", at: clock.now().toISOString(), error: lastLineOf(result.err) || "git failed" });

  // `life` BR-06: Selo Ops' own change committed at once; markdown files alone are staged. A refused add or commit
  // shows as a failed sync (`app` FR-39) and returns false, so that it is never taken as saved.
  const commit = async (dir: string, message: string): Promise<boolean> => {
    const added = await git(dir, ["add", "-A", "--", ...MD_PATHSPEC]);
    if (!added.isOk) {
      // A vault with no markdown file yet matches nothing: nothing to commit.
      if (added.err.includes("did not match")) return true;
      await failed(added);
      return false;
    }
    if ((await git(dir, ["diff", "--cached", "--quiet"])).isOk) return true;
    const done = await git(dir, ["commit", "-q", "-m", message]);
    if (!done.isOk) await failed(done);
    return done.isOk;
  };

  const rewriteLinks = (dir: string, from: string, to: string) => {
    for (const rel of walk(dir)) {
      const text = readFileSync(join(dir, rel), "utf8");
      const next = text.replace(LINK, (whole, target: string, section: string | undefined, alias: string | undefined) => (key(target) === key(from) ? `[[${to}${section ?? ""}${alias ?? ""}]]` : whole));
      if (next !== text) writeFileSync(join(dir, rel), next);
    }
  };

  return {
    isValidName,
    async state(): Promise<Vault> {
      const vault = await setting();
      if (vault === null) return { path: null, state: "none", syncedAt: null, error: null };
      if (vault.isDemo === true) return { path: vault.path, state: "demo", syncedAt: null, error: null };
      const sync = (await appSettings.read(SYNC_KEY)) as SyncState | undefined;
      return { path: vault.path, state: sync?.state ?? "saved", syncedAt: sync?.at ?? null, error: sync?.error ?? null };
    },

    // `life` BR-04: an existing folder holding a git checkout with an `origin` remote.
    async setFolder(path: string): Promise<Vault> {
      const dir = resolve(path);
      if (!isAbsolute(path) || statSync(dir, { throwIfNoEntry: false })?.isDirectory() !== true) throw new BusinessRuleError("vault_missing", `${path} is not an existing folder`);
      if (!existsSync(join(dir, ".git"))) throw new BusinessRuleError("vault_not_git", `${path} is not a git checkout`);
      if (!(await git(dir, ["remote", "get-url", "origin"])).isOk) throw new BusinessRuleError("vault_no_origin", `${path} has no origin remote`);
      await appSettings.write(VAULT_KEY, { path: dir });
      await setSync({ state: "saved", at: null, error: null });
      return this.state();
    },

    async count(): Promise<number | null> {
      const vault = await setting();
      return vault === null || !existsSync(vault.path) ? null : walk(vault.path).length;
    },

    async list(q?: string): Promise<{ notes: NoteSummary[] }> {
      const dir = await root();
      const names = await catalog();
      const needle = q?.toLowerCase() ?? "";
      const notes = walk(dir)
        .filter((rel) => needle === "" || titleOf(rel).toLowerCase().includes(needle) || readFileSync(join(dir, rel), "utf8").toLowerCase().includes(needle))
        .map((rel) => summaryOf(dir, rel, names))
        .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
      return { notes };
    },

    async read(path: string): Promise<Note> {
      const dir = await root();
      return readNote(dir, resolveNote(dir, path));
    },

    // `besidePath`: in that note's folder (`life-note` FR-01), whatever the filing says.
    async create(title: string, filing: Filing, besidePath?: string): Promise<Note> {
      const dir = await root();
      return serial(async () => {
        assertTitle(dir, title, null);
        const folder = besidePath === undefined ? folderOfFiling(filing, await catalog()) : dirname(resolveNote(dir, besidePath)).replace(/^\.$/, "");
        const rel = folder === "" ? `${title}.md` : `${folder}/${title}.md`;
        mkdirSync(join(dir, folder), { recursive: true });
        writeFileSync(join(dir, rel), "", { flag: "wx" });
        await commit(dir, `lifeos: add ${title}`);
        return readNote(dir, rel);
      });
    },

    // `life` BR-05, BR-07: refused when the file changed since it was read; a new title rewrites every link citing it.
    async save(path: string, input: NoteSave): Promise<Note> {
      const dir = await root();
      return serial(async () => {
        const rel = resolveNote(dir, path);
        if (versionOf(readFileSync(join(dir, rel))) !== input.version) throw new ConflictError("note_changed", "The note changed since it was read: reload it");
        const title = input.title ?? titleOf(rel);
        if (title !== titleOf(rel)) assertTitle(dir, title, rel);
        const folder = input.filing === undefined ? dirname(rel).replace(/^\.$/, "") : folderOfFiling(input.filing, await catalog());
        const target = folder === "" ? `${title}.md` : `${folder}/${title}.md`;
        // The move first: a refused one (`title_taken`, `folder_busy`) leaves the file as it was read.
        if (target !== rel) {
          // Only a change of case may land on the note's own file (case-insensitive file systems).
          if (key(target) !== key(rel) && existsSync(join(dir, target))) throw new ConflictError("title_taken", `${target} already exists`);
          mkdirSync(join(dir, folder), { recursive: true });
          moveOrRefuse(join(dir, rel), join(dir, target));
        }
        if (input.text !== undefined) writeFileSync(join(dir, target), input.text);
        if (key(title) !== key(titleOf(rel))) rewriteLinks(dir, titleOf(rel), title);
        await commit(dir, `lifeos: save ${title}`);
        return readNote(dir, target);
      });
    },

    async remove(path: string): Promise<void> {
      const dir = await root();
      await serial(async () => {
        const rel = resolveNote(dir, path);
        unlinkSync(join(dir, rel));
        await commit(dir, `lifeos: delete ${titleOf(rel)}`);
      });
    },

    // `life` BR-04: an Area or a project renamed (or a project moved to another Area) moves its folder, before the
    // database changes, so that a refused move leaves both as they were.
    async moveFolder(from: string[], to: string[]): Promise<void> {
      const vault = await setting();
      if (vault === null) return;
      const dir = vault.path;
      await serial(async () => {
        const source = join(dir, AREAS_DIR, ...from);
        const target = join(dir, AREAS_DIR, ...to);
        if (!existsSync(source) || source === target) return;
        if (key(source) !== key(target) && existsSync(target)) throw new ConflictError("folder_exists", `${target} already exists`);
        mkdirSync(dirname(target), { recursive: true });
        moveOrRefuse(source, target);
        await commit(dir, `lifeos: move ${to.join("/")}`);
      });
    },

    // `life` BR-01: a deleted Area's or project's notes go to the vault's root, never deleted; a note whose title the
    // root already holds (one written by hand) stays where it is, so that nothing is overwritten.
    async releaseFolder(folder: string[]): Promise<void> {
      const vault = await setting();
      if (vault === null) return;
      const dir = vault.path;
      await serial(async () => {
        const source = join(dir, AREAS_DIR, ...folder);
        if (!existsSync(source)) return;
        const prefix = `${toPosix(join(AREAS_DIR, ...folder))}/`;
        for (const rel of walk(dir).filter((r) => r.startsWith(prefix))) {
          const target = join(dir, basename(rel));
          if (!existsSync(target)) moveOrRefuse(join(dir, rel), target);
        }
        removeEmpty(source);
        await commit(dir, `lifeos: release ${folder.join("/")}`);
      });
    },

    // `life` BR-06: every 10 minutes, the notes changed outside committed, GitHub's changes taken, then pushed; a conflict
    // aborts the rebase and pauses the sync until a later one is clean; never a forced push.
    async sync(): Promise<void> {
      const vault = await setting();
      if (vault === null || vault.isDemo === true || !existsSync(vault.path)) return;
      const dir = vault.path;
      await serial(async () => {
        if (!(await commit(dir, "lifeos: notes changed outside Selo Ops"))) return;
        const fetched = await git(dir, ["fetch", "-q", "origin"]);
        if (!fetched.isOk) return failed(fetched);
        const branch = (await git(dir, ["rev-parse", "--abbrev-ref", "HEAD"])).out.trim();
        if (branch === "" || branch === "HEAD") return failed({ isOk: false, out: "", err: "The vault is on no branch" });
        if ((await git(dir, ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}`])).isOk) {
          const rebased = await git(dir, ["rebase", "--autostash", `refs/remotes/origin/${branch}`]);
          if (!rebased.isOk) {
            const rebaseDirs = await Promise.all(["rebase-merge", "rebase-apply"].map(async (name) => (await git(dir, ["rev-parse", "--git-path", name])).out.trim()));
            if (rebaseDirs.some((p) => p !== "" && existsSync(resolve(dir, p)))) {
              await git(dir, ["rebase", "--abort"]);
              return setSync({ state: "conflict", at: clock.now().toISOString(), error: null });
            }
            return failed(rebased);
          }
          // The person's own uncommitted files put back over GitHub's changes: a conflict there is a failed sync.
          if (/autostash/i.test(rebased.err) && /conflict/i.test(rebased.err)) return failed(rebased);
        }
        const pushed = await git(dir, ["push", "-q", "origin", "HEAD"]);
        if (!pushed.isOk) return failed(pushed);
        await setSync({ state: "saved", at: clock.now().toISOString(), error: null });
      });
    },
  };
}

export type VaultService = ReturnType<typeof createVault>;
