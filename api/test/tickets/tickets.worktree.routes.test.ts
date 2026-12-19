import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sessionLandings } from "../../src/features/sessions/sessions.table.js";
import { ticketsResponseSchema } from "../../src/features/tickets/tickets.schema.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `ticket` BR-18: another session of the ticket's worktree registered its work again, or landed it.

const WORKTREE = "export";

describe("a ticket follows the work of its worktree", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let id: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    root = ctx.code.repo("ledger-api").replace(/\\/g, "/");
    id = rootKeyOf(root);
    ctx.seed.project(buildProjectFile({ root }));
    ctx.clock.set("2026-11-23T10:00:00.000Z");
  });

  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const list = async () => ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/tickets`).expect(200)).body).tickets;
  const path = () => `${root}/.claude/worktrees/${WORKTREE}`;
  const session = (sessionId: string, sha: string, folder = path()) =>
    ctx.seed.session(buildSessionFile({ sessionId, root: folder, status: "ended", current: buildRun({ phase: "job-done", commits: [{ sha, subject: "feat(home): export" }] }) }));
  // A dev ticket the dev agent started `sessionId` for.
  const ticket = (n: number, sessionId: string, handedAt = "2026-11-23T09:00:00.000Z") => ({
    id: n, type: "dev", status: "in_progress", isStatusManual: false, title: `Export ${String(n)}`, fields: {}, estimate: null, intake: "manual", rawText: null, suggestedType: null, source: null,
    createdAt: handedAt, handedAt, sessionId, landed: null, researchSessionId: null,
    history: [{ at: handedAt, kind: "launched", from: "new", to: "in_progress" }, { at: handedAt, kind: "session", from: null, to: sessionId }],
  });
  const tickets = (...list: object[]) => write(".planning/tickets.json", JSON.stringify({ next: list.length + 1, tickets: list }));
  const entry = (sha: string, readyAt = "2026-11-23T09:30:00.000Z") =>
    write(`.git/selo/landings/${WORKTREE}.json`, JSON.stringify({ worktree: WORKTREE, path: path(), branch: WORKTREE, baseBranch: "main", sha, subject: "feat(home): export", changelog: "- Ajouté — Export.", readyAt, status: "ready" }));

  it("keeps its work, with no stall, once another session of its worktree registered it again", async () => {
    // Arrange
    session("s-first", "aaaaaaa1");
    session("s-again", "bbbbbbb2");
    tickets(ticket(1, "s-first"));
    entry("bbbbbbb2");

    // Act
    const [followed] = await list();

    // Assert
    expect(followed).toMatchObject({ stall: null, sessionId: "s-first", landingWorktree: WORKTREE });
  });

  it("keeps its work while a session outside its worktree registered it again, as a landing does after a conflict", async () => {
    // Arrange
    session("s-first", "aaaaaaa1");
    tickets(ticket(1, "s-first"));
    entry("bbbbbbb2");

    // Act, Assert
    expect((await list())[0]).toMatchObject({ stall: null, landingWorktree: WORKTREE });
  });

  it("leaves the work to the ticket that recorded its session when the worktree's name is reused", async () => {
    // Arrange
    session("s-first", "aaaaaaa1");
    session("s-other", "bbbbbbb2");
    tickets(ticket(1, "s-first"), ticket(2, "s-other"));
    entry("bbbbbbb2");

    // Act, Assert
    expect((await list()).map((t) => [t.landingWorktree, t.stall])).toEqual([[null, "session_ended"], [WORKTREE, null]]);
  });

  it("gives the work of a session no ticket recorded to the ticket of the worktree handed last", async () => {
    // Arrange
    session("s-first", "aaaaaaa1");
    session("s-second", "ccccccc3");
    session("s-again", "bbbbbbb2");
    tickets(ticket(1, "s-first", "2026-11-23T08:00:00.000Z"), ticket(2, "s-second"));
    entry("bbbbbbb2");

    // Act, Assert
    expect((await list()).map((t) => t.landingWorktree)).toEqual([null, WORKTREE]);
  });

  it("never takes a work registered before its hand-off, nor one of the project's own checkout, a session done there reading « Mergé » (`session` BR-91)", async () => {
    // Arrange
    session("s-first", "aaaaaaa1");
    session("s-again", "bbbbbbb2");
    tickets(ticket(1, "s-first"));
    entry("bbbbbbb2", "2026-11-23T08:00:00.000Z");
    const older = await list();
    session("s-first", "aaaaaaa1", root);
    session("s-again", "bbbbbbb2", root);
    entry("bbbbbbb2");

    // Act
    const inCheckout = await list();

    // Assert
    expect(older.map((t) => [t.landingWorktree, t.status, t.stall])).toEqual([[null, "building", "session_ended"]]);
    expect(inCheckout.map((t) => [t.landingWorktree, t.status, t.stall])).toEqual([[null, "done", null]]);
  });

  it("reads « Livré » once the work landed under another session of its worktree, the board not read meanwhile", async () => {
    // Arrange
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", env: { ...process.env, GIT_COMMITTER_DATE: "2026-11-23T09:45:00Z" } }).trim();
    git("init", "-q", "-b", "main");
    for (const [key, value] of [["user.email", "test@example.com"], ["user.name", "Test"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]] as const) git("config", key, value);
    write(".planning/changelog.md", "# Changelog\n\n## 0.2 — 2026-11-23\n\n- Ajouté — Export.\n");
    git("add", "--", ".planning/changelog.md");
    git("commit", "-q", "-m", "feat(home): export");
    session("s-first", "aaaaaaa1");
    session("s-again", "bbbbbbb2");
    await ctx.db.insert(sessionLandings).values({ sessionId: "s-landing", worktree: WORKTREE, worktreePath: path(), sha: "bbbbbbb2", landedSessionId: "s-again", developingSessionId: "s-again", changelog: "- Ajouté — Export.", subject: "feat(home): export", linkedAt: new Date("2026-11-23T09:40:00Z") });
    tickets(ticket(1, "s-first"));

    // Act
    const [landed] = await list();

    // Assert
    expect(landed).toMatchObject({ status: "done", stall: null });
    expect(git("rev-parse", "HEAD").startsWith(landed?.landed?.sha ?? "none")).toBe(true);
  });

  // `ticket` BR-26: an archived ticket the person never moved keeps « Archivé » once its work lands.
  it("keeps an archived ticket archived once its work lands, its landing recorded", async () => {
    // Arrange
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", env: { ...process.env, GIT_COMMITTER_DATE: "2026-11-23T09:45:00Z" } }).trim();
    git("init", "-q", "-b", "main");
    for (const [key, value] of [["user.email", "test@example.com"], ["user.name", "Test"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]] as const) git("config", key, value);
    write(".planning/changelog.md", "# Changelog\n\n## 0.2 — 2026-11-23\n\n- Ajouté — Export.\n");
    git("add", "--", ".planning/changelog.md");
    git("commit", "-q", "-m", "feat(home): export");
    session("s-first", "aaaaaaa1");
    await ctx.db.insert(sessionLandings).values({ sessionId: "s-landing", worktree: WORKTREE, worktreePath: path(), sha: "aaaaaaa1", landedSessionId: "s-first", developingSessionId: "s-first", changelog: "- Ajouté — Export.", subject: "feat(home): export", linkedAt: new Date("2026-11-23T09:40:00Z") });
    // A second ticket waiting for its own work, so that the read looks for the landings.
    tickets({ ...ticket(1, "s-first"), status: "archived" }, ticket(2, "s-other"));

    // Act
    await list();

    // Assert
    const stored = (JSON.parse(readFileSync(join(root, ".planning/tickets.json"), "utf8")) as { tickets: { id: number; status: string; isStatusManual: boolean; landed: unknown }[] }).tickets[0];
    expect(stored).toMatchObject({ id: 1, status: "archived", isStatusManual: false });
    expect(stored?.landed).not.toBeNull();
  });

  it("names the waiting entry of an archived ticket beside the count, never in a ticket of the read", async () => {
    // Arrange
    session("s-first", "aaaaaaa1");
    tickets({ ...ticket(1, "s-first"), status: "archived", isStatusManual: true });
    entry("aaaaaaa1");

    // Act
    const res = ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/tickets`).expect(200)).body);

    // Assert
    expect([res.tickets, res.archivedCount, res.archivedWaitingWorktrees]).toEqual([[], 1, [WORKTREE]]);
  });

  // `ticket` BR-19: a ticket of another project handed on to this one (`dev-agent` BR-14) follows its work here.
  it("reads « Livré » on its own project's board once its work landed in the project it was handed on to", async () => {
    // Arrange
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", env: { ...process.env, GIT_COMMITTER_DATE: "2026-11-23T09:45:00Z" } }).trim();
    git("init", "-q", "-b", "main");
    for (const [key, value] of [["user.email", "test@example.com"], ["user.name", "Test"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]] as const) git("config", key, value);
    write(".planning/changelog.md", "# Changelog\n\n## 0.2 — 2026-11-23\n\n- Corrigé — Hook.\n");
    git("add", "--", ".planning/changelog.md");
    git("commit", "-q", "-m", "fix(app): hook");
    session("s-child", "ccccccc3");
    await ctx.db.insert(sessionLandings).values({ sessionId: "s-landing", worktree: WORKTREE, worktreePath: path(), sha: "ccccccc3", landedSessionId: "s-child", developingSessionId: "s-child", changelog: "- Corrigé — Hook.", subject: "fix(app): hook", linkedAt: new Date("2026-11-23T09:40:00Z") });
    const origin = ctx.code.repo("selo-ops").replace(/\\/g, "/");
    ctx.seed.project(buildProjectFile({ root: origin, manifest: { name: "selo-ops" } }));
    mkdirSync(join(origin, ".planning"), { recursive: true });
    writeFileSync(join(origin, ".planning/tickets.json"), JSON.stringify({ next: 2, tickets: [{ ...ticket(1, "s-child"), workProjectId: id }] }));

    // Act
    const [landed] = ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${rootKeyOf(origin)}/tickets`).expect(200)).body).tickets;

    // Assert
    expect(landed).toMatchObject({ status: "done", stall: null, workProjectId: id });
    expect(git("rev-parse", "HEAD").startsWith(landed?.landed?.sha ?? "none")).toBe(true);
  });
});
