import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createOpsExportReader, endStaleLiveSessions, isFolderGone, oncePerTurn, pruneDeadProjectFiles } from "../../src/features/sessions/sessions.export.js";
import { buildProjectFile, buildSessionFile, rootKeyOf } from "../factories.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-11-20T12:00:00.000Z");

describe("ops export reader", () => {
  let dir: string;
  let codeDir: string;
  const projectPath = (root: string) => join(dir, "projects", `${rootKeyOf(root)}.json`);
  const writeProject = (root: string, name: string) => {
    mkdirSync(join(dir, "projects"), { recursive: true });
    writeFileSync(projectPath(root), JSON.stringify(buildProjectFile({ root, manifest: { name } })));
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "selo-ops-export-"));
    codeDir = mkdtempSync(join(tmpdir(), "selo-ops-code-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(codeDir, { recursive: true, force: true });
  });

  describe("cache", () => {
    it("keeps a file parsed once while its mtime and size stay", () => {
      // Arrange
      writeProject(codeDir, "ledger-a");
      const reader = createOpsExportReader(dir);

      // Act
      const first = reader.read().projects[0];
      const second = reader.read().projects[0];

      // Assert
      expect(second).toBe(first);
    });

    it("parses a file again when its size changes", () => {
      // Arrange
      writeProject(codeDir, "ledger-a");
      const reader = createOpsExportReader(dir);
      reader.read();

      // Act
      writeProject(codeDir, "ledger-longer");
      const read = reader.read();

      // Assert
      expect(read.projects.map((p) => p.manifest?.name)).toEqual(["ledger-longer"]);
    });

    it("parses a file again when only its mtime changes", () => {
      // Arrange
      writeProject(codeDir, "ledger-a");
      utimesSync(projectPath(codeDir), new Date(NOW.getTime() - DAY_MS), new Date(NOW.getTime() - DAY_MS));
      const reader = createOpsExportReader(dir);
      reader.read();

      // Act
      writeProject(codeDir, "ledger-b");
      utimesSync(projectPath(codeDir), NOW, NOW);
      const read = reader.read();

      // Assert
      expect(read.projects.map((p) => p.manifest?.name)).toEqual(["ledger-b"]);
    });

    it("drops a file removed since the last read", () => {
      // Arrange
      writeProject(codeDir, "ledger-a");
      const reader = createOpsExportReader(dir);
      reader.read();

      // Act
      rmSync(projectPath(codeDir));
      const read = reader.read();

      // Assert
      expect(read.projects).toEqual([]);
    });
  });

  it("is read once for the callers of one turn, and again on the next", async () => {
    // Arrange
    writeProject(codeDir, "ledger-a");
    const reader = oncePerTurn(createOpsExportReader(dir));
    const first = reader.read();
    writeProject(codeDir, "ledger-longer");

    // Act
    const sameTurn = reader.read();
    await new Promise((resolve) => setImmediate(resolve));
    const nextTurn = reader.read();

    // Assert
    expect(sameTurn).toBe(first);
    expect(nextTurn.projects.map((p) => p.manifest?.name)).toEqual(["ledger-longer"]);
  });

  describe("dead project files", () => {
    it("skips a project file whose folder no longer exists", () => {
      // Arrange
      const gone = join(codeDir, "removed-worktree");
      writeProject(codeDir, "present");
      writeProject(gone, "gone");

      // Act
      const read = createOpsExportReader(dir).read();

      // Assert
      expect(read.projects.map((p) => p.manifest?.name)).toEqual(["present"]);
      expect(read.goneProjects.map((p) => p.manifest?.name)).toEqual(["gone"]);
    });

    it("tells a missing folder from an existing one, a file in the path being missing too", () => {
      // Arrange
      writeFileSync(join(codeDir, "file.txt"), "");

      // Act / Assert
      expect(isFolderGone(codeDir)).toBe(false);
      expect(isFolderGone(join(codeDir, "missing"))).toBe(true);
      expect(isFolderGone(join(codeDir, "file.txt", "sub"))).toBe(true);
    });

    it("deletes a file whose folder is gone and untouched for more than 24 hours, keeping recent and present ones", () => {
      // Arrange
      const age = (root: string, days: number) => {
        const at = new Date(NOW.getTime() - days * DAY_MS);
        utimesSync(projectPath(root), at, at);
      };
      const goneOld = join(codeDir, "gone-old");
      const goneRecent = join(codeDir, "gone-recent");
      writeProject(goneOld, "gone-old");
      age(goneOld, 25 / 24);
      writeProject(goneRecent, "gone-recent");
      age(goneRecent, 23 / 24);
      writeProject(codeDir, "present-old");
      age(codeDir, 30);

      // Act
      const result = pruneDeadProjectFiles(dir, NOW);

      // Assert
      expect(result).toEqual({ skipped: 1, deleted: 1 });
      expect(existsSync(projectPath(goneOld))).toBe(false);
      expect(existsSync(projectPath(goneRecent))).toBe(true);
      expect(existsSync(projectPath(codeDir))).toBe(true);
    });

    it("never skips nor deletes a file whose folder fails to stat for another reason", () => {
      // Arrange: a path the system refuses to stat (ERR_INVALID_ARG_VALUE), as it would a permission or network error
      const unstatable = join(codeDir, "bad\0path");
      writeProject(unstatable, "unstatable");
      utimesSync(projectPath(unstatable), new Date(NOW.getTime() - 30 * DAY_MS), new Date(NOW.getTime() - 30 * DAY_MS));

      // Act
      const result = pruneDeadProjectFiles(dir, NOW);
      const read = createOpsExportReader(dir).read();

      // Assert
      expect(isFolderGone(unstatable)).toBe(false);
      expect(result).toEqual({ skipped: 0, deleted: 0 });
      expect(existsSync(projectPath(unstatable))).toBe(true);
      expect(read.projects.map((p) => p.manifest?.name)).toEqual(["unstatable"]);
    });
  });

  describe("stale live sessions (`session` BR-66)", () => {
    const sessionPath = (id: string) => join(dir, "sessions", `${id}.json`);
    // An unknown key too: the rewrite keeps every key, not only those the schema declares.
    const writeSession = (id: string, status: string, days: number) => {
      mkdirSync(join(dir, "sessions"), { recursive: true });
      writeFileSync(sessionPath(id), `${JSON.stringify({ ...buildSessionFile({ sessionId: id, status }), futureKey: { kept: true } }, null, 2)}
`);
      const at = new Date(NOW.getTime() - days * DAY_MS);
      utimesSync(sessionPath(id), at, at);
    };
    const read = (id: string) => JSON.parse(readFileSync(sessionPath(id), "utf8")) as Record<string, unknown>;

    it("ends a live session no live process names and no hook wrote for more than 7 days, every other key and its mtime kept", () => {
      // Arrange
      writeSession("s-stale", "live", 8);
      const before = read("s-stale");
      const mtimeBefore = statSync(sessionPath("s-stale")).mtimeMs;

      // Act
      const result = endStaleLiveSessions(dir, NOW, new Set());

      // Assert
      expect(result).toEqual({ ended: 1 });
      expect(read("s-stale")).toEqual({ ...before, status: "ended" });
      expect(statSync(sessionPath("s-stale")).mtimeMs).toBe(mtimeBefore);
    });

    it("leaves a recent live session, one a live process names, and an ended one as they are", () => {
      // Arrange
      writeSession("s-recent", "live", 6);
      writeSession("s-running", "live", 30);
      writeSession("s-ended", "ended", 30);
      const before = ["s-recent", "s-running", "s-ended"].map((id) => readFileSync(sessionPath(id), "utf8"));

      // Act
      const result = endStaleLiveSessions(dir, NOW, new Set(["s-running"]));

      // Assert
      expect(result).toEqual({ ended: 0 });
      expect(["s-recent", "s-running", "s-ended"].map((id) => readFileSync(sessionPath(id), "utf8"))).toEqual(before);
    });

    it("gives the reader the purged files on its next read, its cache dropping them", () => {
      // Arrange
      writeSession("s-stale", "live", 8);
      const gone = join(codeDir, "gone");
      writeProject(gone, "gone");
      utimesSync(projectPath(gone), new Date(NOW.getTime() - 2 * DAY_MS), new Date(NOW.getTime() - 2 * DAY_MS));
      const reader = createOpsExportReader(dir);
      const first = reader.read();

      // Act
      endStaleLiveSessions(dir, NOW, new Set());
      pruneDeadProjectFiles(dir, NOW);
      const second = reader.read();

      // Assert
      expect(first.sessions.map((s) => s.status)).toEqual(["live"]);
      expect(first.goneProjects).toHaveLength(1);
      expect(second.sessions.map((s) => s.status)).toEqual(["ended"]);
      expect(second.goneProjects).toHaveLength(0);
    });
  });

  describe("transcripts (`session` BR-14)", () => {
    const writeSession = (sessionId: string, transcriptPath: string) => {
      mkdirSync(join(dir, "sessions"), { recursive: true });
      writeFileSync(join(dir, "sessions", `${sessionId}.json`), JSON.stringify(buildSessionFile({ sessionId, transcriptPath })));
    };
    const writeTranscript = (folder: string, sessionId: string) => {
      mkdirSync(join(codeDir, folder), { recursive: true });
      writeFileSync(join(codeDir, folder, `${sessionId}.jsonl`), "");
    };

    it("keeps a session whose transcript moved under its worktree's folder, read from there, and drops one whose transcript is gone", () => {
      // Arrange: the file still names the folder the session started in
      writeTranscript("C--code-ledger-api--claude-worktrees-due-date", "s-moved");
      writeTranscript("C--code-ledger-api-other", "s-elsewhere");
      writeSession("s-moved", join(codeDir, "C--code-ledger-api", "s-moved.jsonl"));
      writeSession("s-gone", join(codeDir, "C--code-ledger-api", "s-gone.jsonl"));

      // Act
      const read = createOpsExportReader(dir).read();

      // Assert
      expect(read.sessions.map((s) => [s.sessionId, s.transcriptPath])).toEqual([["s-moved", join(codeDir, "C--code-ledger-api--claude-worktrees-due-date", "s-moved.jsonl")]]);
      expect([...read.deletedSessionIds]).toEqual(["s-gone"]);
    });

    it("reads a moved transcript again from where it was found, and drops the session once it is deleted there", () => {
      // Arrange
      writeTranscript("C--code-ledger-api--claude-worktrees-due-date", "s-moved");
      writeSession("s-moved", join(codeDir, "C--code-ledger-api", "s-moved.jsonl"));
      const reader = createOpsExportReader(dir);
      reader.read();

      // Act
      const again = reader.read().sessions.map((s) => s.sessionId);
      rmSync(join(codeDir, "C--code-ledger-api--claude-worktrees-due-date", "s-moved.jsonl"));
      const deleted = [...reader.read().deletedSessionIds];

      // Assert
      expect(again).toEqual(["s-moved"]);
      expect(deleted).toEqual(["s-moved"]);
    });

    it("keeps a session whose transcript moved back to its base folder or to another worktree's, its file still naming the worktree's folder it left", () => {
      // Arrange: the files still name the worktree's folder, which Claude Code removed with the move
      writeTranscript("C--code-ledger-api", "s-back");
      writeTranscript("C--code-ledger-api--claude-worktrees-other", "s-across");
      writeSession("s-back", join(codeDir, "C--code-ledger-api--claude-worktrees-due-date", "s-back.jsonl"));
      writeSession("s-across", join(codeDir, "C--code-ledger-api--claude-worktrees-due-date", "s-across.jsonl"));
      writeSession("s-gone", join(codeDir, "C--code-ledger-api--claude-worktrees-due-date", "s-gone.jsonl"));

      // Act
      const read = createOpsExportReader(dir).read();

      // Assert
      expect(new Map(read.sessions.map((s) => [s.sessionId, s.transcriptPath]))).toEqual(
        new Map([
          ["s-back", join(codeDir, "C--code-ledger-api", "s-back.jsonl")],
          ["s-across", join(codeDir, "C--code-ledger-api--claude-worktrees-other", "s-across.jsonl")],
        ]),
      );
      expect([...read.deletedSessionIds]).toEqual(["s-gone"]);
    });

    it("keeps listing a session while it leaves its worktree, its transcript moved back before its file names it again", () => {
      // Arrange: inside the worktree, the hooks name the transcript under the worktree's folder
      writeTranscript("C--code-ledger-api--claude-worktrees-due-date", "s-leaving");
      writeSession("s-leaving", join(codeDir, "C--code-ledger-api--claude-worktrees-due-date", "s-leaving.jsonl"));
      const reader = createOpsExportReader(dir);
      const inside = reader.read().sessions.map((s) => s.sessionId);

      // Act: the session leaves the worktree, Claude Code moves the transcript back, no hook has written since
      rmSync(join(codeDir, "C--code-ledger-api--claude-worktrees-due-date"), { recursive: true });
      writeTranscript("C--code-ledger-api", "s-leaving");
      const left = reader.read();

      // Assert
      expect(inside).toEqual(["s-leaving"]);
      expect(left.sessions.map((s) => [s.sessionId, s.transcriptPath])).toEqual([["s-leaving", join(codeDir, "C--code-ledger-api", "s-leaving.jsonl")]]);
      expect([...left.deletedSessionIds]).toEqual([]);
    });

    it("finds a live session's transcript once its move ends, though a read in the middle of the move missed it", () => {
      // Arrange: read while the transcript has left the worktree's folder and is not in the base folder yet
      writeSession("s-moving", join(codeDir, "C--code-ledger-api--claude-worktrees-due-date", "s-moving.jsonl"));
      const reader = createOpsExportReader(dir);
      const during = [...reader.read().deletedSessionIds];

      // Act: the move ends, no hook has written since
      writeTranscript("C--code-ledger-api", "s-moving");
      const after = reader.read();

      // Assert
      expect(during).toEqual(["s-moving"]);
      expect(after.sessions.map((s) => [s.sessionId, s.transcriptPath])).toEqual([["s-moving", join(codeDir, "C--code-ledger-api", "s-moving.jsonl")]]);
    });

    it("leaves an ended session whose transcript was missing gone until its file changes, its folders not scanned again", () => {
      // Arrange
      mkdirSync(join(dir, "sessions"), { recursive: true });
      writeFileSync(join(dir, "sessions", "s-ended.json"), JSON.stringify(buildSessionFile({ sessionId: "s-ended", status: "ended", transcriptPath: join(codeDir, "C--code-ledger-api--claude-worktrees-due-date", "s-ended.jsonl") })));
      const reader = createOpsExportReader(dir);
      reader.read();

      // Act
      writeTranscript("C--code-ledger-api", "s-ended");
      const again = reader.read();

      // Assert
      expect([...again.deletedSessionIds]).toEqual(["s-ended"]);
    });
  });
});
