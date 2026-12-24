import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createOnBaseReader } from "../../src/features/projects/projects.onbase.js";
import type { SessionLanding } from "../../src/features/sessions/sessions.table.js";
import type { SessionFile } from "../../src/features/sessions/sessions.export.js";
import { buildSessionFile } from "../factories.js";
import { createTestClock, initRepository } from "../setup.js";

// `project` BR-16, `session` BR-91: whether a work is on the base branch, from its commits, on a real repository; the
// landings recorded and the export's sessions given by hand.

const LAND = "land-1";
const LAUNCHED = "2026-11-23T10:00:00.500Z";
const ENDED = "2026-11-23T10:10:00.000Z";

describe("on the base branch", () => {
  let root: string;
  let rows: SessionLanding[];
  let files: SessionFile[];
  let clock: ReturnType<typeof createTestClock>;
  let onBase: ReturnType<typeof createOnBaseReader>;

  beforeEach(() => {
    root = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-ops-onbase-"))).replace(/\\/g, "/");
    initRepository(root);
    rows = [];
    files = [buildSessionFile({ sessionId: LAND, root, writtenAt: ENDED }) as SessionFile];
    clock = createTestClock();
    onBase = createOnBaseReader({ landings: { list: () => Promise.resolve(rows) }, opsExport: { read: () => ({ sessions: files, projects: [] }) as never }, clock });
    commit("chore: start", { "shared.txt": "a\nb\nc\nd\ne\nf\ng\n" }, "2026-11-23T09:00:00Z");
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const commit = (subject: string, contents: Record<string, string>, at = "2026-11-23T09:30:00Z") => {
    for (const [file, text] of Object.entries(contents)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    }
    git("add", ".");
    execFileSync("git", ["commit", "-q", "-m", subject], { cwd: root, env: { ...process.env, GIT_COMMITTER_DATE: at } });
    return git("rev-parse", "--short", "HEAD");
  };
  // One commit on its own branch from main, main checked out again.
  const work = (branch: string, subject: string, contents: Record<string, string>) => {
    git("checkout", "-q", "-b", branch, "main");
    const sha = commit(subject, contents);
    git("checkout", "-q", "main");
    return sha;
  };
  const pathOf = (name: string) => `${root}/.claude/worktrees/${name}`;
  const landing = (worktree: string, sha: string, subject: string | null, extra: Partial<SessionLanding> = {}): SessionLanding => ({
    sessionId: LAND, worktree, worktreePath: pathOf(worktree), sha, landedSessionId: null, developingSessionId: null, changelog: null, subject, linkedAt: new Date(LAUNCHED), ...extra,
  });
  const isLanded = (name: string, sha: string) => onBase.isLanded(root, "main", { path: pathOf(name), sha });
  // A train's two works, each changing its own part of one file: the second lands merged with the first.
  const TAGS = "feat(home): tags";
  const SIZES = "feat(home): sizes";
  const train = () => {
    const tags = work("tags", TAGS, { "shared.txt": "A\nb\nc\nd\ne\nf\ng\n" });
    const sizes = work("sizes", SIZES, { "shared.txt": "a\nb\nc\nd\ne\nf\nG\n", ".planning/changelog.d/sizes.md": "- Ajouté — Tailles.\n" });
    return { tags, sizes };
  };
  const landTrain = (at = "2026-11-23T10:05:00Z") => {
    commit(TAGS, { "shared.txt": "A\nb\nc\nd\ne\nf\ng\n" }, at);
    commit(SIZES, { "shared.txt": "A\nb\nc\nd\ne\nf\nG\n" }, at);
  };

  describe("a worktree's commit", () => {
    it("reads both works of a train that share a file as landed, from the landing recorded", async () => {
      const { tags, sizes } = train();
      rows = [landing("tags", tags, TAGS), landing("sizes", sizes, SIZES)];
      landTrain();

      expect([await isLanded("tags", tags), await isLanded("sizes", sizes)]).toEqual([true, true]);
    });

    it("reads a work merged with another one as not landed with no landing recorded for that commit", async () => {
      const { tags, sizes } = train();
      rows = [landing("sizes", tags, SIZES)];
      landTrain();

      expect(await isLanded("sizes", sizes)).toBe(false);
    });

    it("never reads a landing launched but failed as landed, whatever another work lands later under its subject", async () => {
      const { sizes } = train();
      rows = [landing("sizes", sizes, SIZES)];
      const failed = await isLanded("sizes", sizes);
      // After the landing session's last write.
      commit(SIZES, { "shared.txt": "another work\n" }, "2026-11-23T10:30:00Z");
      const later = await isLanded("sizes", sizes);
      // Its session written again since, but the project's next landing had started.
      files = [buildSessionFile({ sessionId: LAND, root, writtenAt: "2026-11-23T11:00:00.000Z" }) as SessionFile];
      rows.push(landing("other", "abcdef1", "feat(home): other", { sessionId: "land-2", linkedAt: new Date("2026-11-23T10:20:00Z") }));

      expect([failed, later, await isLanded("sizes", sizes)]).toEqual([false, false, false]);
    });

    it("reads it as not landed when its landing's commit leaves one of its files out, its session is gone, or its subject is another entry's too", async () => {
      const sha = work("sizes", SIZES, { "shared.txt": "a\nb\nc\nd\ne\nf\nG\n", "own.txt": "own\n" });
      rows = [landing("sizes", sha, SIZES)];
      commit(SIZES, { "shared.txt": "A\nb\nc\nd\ne\nf\nG\n" }, "2026-11-23T10:05:00Z");
      const partial = await isLanded("sizes", sha);
      commit(SIZES, { "shared.txt": "Z\n", "own.txt": "merged\n" }, "2026-11-23T10:06:00Z");
      const whole = await isLanded("sizes", sha);
      rows.push(landing("twin", "abcdef1", SIZES));
      const twin = await isLanded("sizes", sha);
      rows.pop();
      files = [];

      expect([partial, whole, twin, await isLanded("sizes", sha)]).toEqual([false, true, false, false]);
    });

    it("reads a work that changed only its changelog fragment by its content alone", async () => {
      const sha = work("notes", "docs: notes", { ".planning/changelog.d/notes.md": "- Ajouté — Notes.\n" });
      rows = [landing("notes", sha, "docs: notes")];
      commit("docs: notes", { "else.txt": "1\n" }, "2026-11-23T10:05:00Z");

      expect(await isLanded("notes", sha)).toBe(false);
    });
  });

  describe("a session's commits", () => {
    const isWorkOnBase = (commits: { sha: string; subject: string }[]) => {
      clock.set(new Date(clock.now().getTime() + 30_000).toISOString());
      return onBase.isWorkOnBase(root, "main", "dev-1", commits);
    };

    it("is on the base branch once its commits are ancestors of it, one git no longer has aside, never with no commit", async () => {
      const sha = commit(TAGS, { "b.txt": "tags\n" });

      expect([await isWorkOnBase([{ sha: "abcdef12", subject: "wip" }, { sha, subject: TAGS }]), await isWorkOnBase([])]).toEqual([true, false]);
    });

    it("is not while its last commit waits on a worktree's branch, a later one of the base branch included, then is once landed", async () => {
      const first = work("sizes", "wip", { "own.txt": "1\n" });
      git("checkout", "-q", "sizes");
      const sizes = commit(SIZES, { "shared.txt": "a\nb\nc\nd\ne\nf\nG\n" });
      git("checkout", "-q", "main");
      const base = commit("docs: idea", { "idea.md": "1\n" });
      const commits = [{ sha: first, subject: "wip" }, { sha: sizes, subject: SIZES }, { sha: base, subject: "docs: idea" }];
      const waiting = await isWorkOnBase(commits);
      rows = [landing("sizes", sizes, SIZES)];
      const launched = await isWorkOnBase(commits);
      commit(SIZES, { "shared.txt": "A\nb\nc\nd\ne\nf\nG\n", "own.txt": "1\n" }, "2026-11-23T10:05:00Z");

      expect([waiting, launched, await isWorkOnBase(commits)]).toEqual([false, false, true]);
    });

    it("follows the commit Selo Ops made of its work when it updated the branch, by the landing recorded for the session", async () => {
      const old = work("old", SIZES, { "shared.txt": "a\nb\nc\nd\ne\nf\nG\n" });
      const updated = work("sizes", SIZES, { "shared.txt": "a\nb\nc\nd\ne\nf\nG\n", "fix.txt": "1\n" });
      rows = [landing("sizes", updated, SIZES, { developingSessionId: "dev-1" })];
      commit(SIZES, { "shared.txt": "A\nb\nc\nd\ne\nf\nG\n", "fix.txt": "1\n" }, "2026-11-23T10:05:00Z");

      expect(await isWorkOnBase([{ sha: old, subject: SIZES }])).toBe(true);
    });

    it("says nothing when git cannot: no base branch, no repository, none of its commits there", async () => {
      const sha = commit(TAGS, { "b.txt": "tags\n" });
      const commits = [{ sha, subject: TAGS }];

      expect([await onBase.isWorkOnBase(root, "gone", "dev-1", commits), await onBase.isWorkOnBase(`${root}/nowhere`, "main", "dev-1", commits), await isWorkOnBase([{ sha: "abcdef12", subject: TAGS }])]).toEqual([null, null, null]);
    });

    it("asks git again only after 30 s", async () => {
      const sha = work("sizes", SIZES, { "own.txt": "1\n" });
      const commits = [{ sha, subject: SIZES }];
      const before = await isWorkOnBase(commits);
      git("merge", "-q", "--no-edit", "sizes");
      const kept = await onBase.isWorkOnBase(root, "main", "dev-1", commits);

      expect([before, kept, await isWorkOnBase(commits)]).toEqual([false, false, true]);
    });
  });
});
