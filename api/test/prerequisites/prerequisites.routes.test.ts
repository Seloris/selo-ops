import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AGENT_TOOLS } from "../../src/features/agent-tools/agent-tools.schema.js";
import { prerequisitesSchema } from "../../src/features/prerequisites/prerequisites.schema.js";
import { ClaudeProcessError, type ClaudeRun } from "../../src/shared/claude.js";
import { AppError, type ProblemDetails } from "../../src/shared/errors.js";
import { BUG_MONITOR_ROOT, createTestContext } from "../setup.js";

// `project` BR-67, BR-68: on fakes and temporary files alone, never `claude` nor the person's configuration.

const ORIGIN = "http://localhost:5173";
const ended = (exitCode: number, stderr = "", stdout = ""): Promise<ClaudeRun> => Promise.resolve({ exitCode, stdout, stderr });
const INSTALL_FLOW = ["install", "selo-flow@selo", "--scope", "user"];

describe("the prerequisites of an added project", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });
  beforeEach(() => ctx.reset());

  const read = async (path?: string) => prerequisitesSchema.parse((await request(ctx.app).get("/v1/prerequisites").query(path === undefined ? {} : { path }).expect(200)).body);
  const install = (name: string) => request(ctx.app).post(`/v1/prerequisites/plugins/${name}/install`).set("Origin", ORIGIN);
  const stateOf = async (name: string) => (await read()).plugins.find((p) => p.name === name)?.state;
  const refusalOf = (res: request.Response) => [res.status, (res.body as ProblemDetails).code];
  // As Claude Code does: the marketplace added, the plugin installed and enabled.
  const installing = (args: string[]) => {
    if (args[0] === "install") ctx.prerequisites.install((args[1] ?? "").split("@")[0] ?? "");
    return ended(0);
  };
  const mainCheckout = () => join(ctx.code.dir, BUG_MONITOR_ROOT);

  describe("GET /v1/prerequisites", () => {
    it("tells them all present", async () => {
      // Arrange
      ctx.prerequisites.install("selo-flow");
      ctx.prerequisites.install("selo-feed");

      // Act
      const found = await read();

      // Assert
      expect(found).toMatchObject({ isClaudeFound: true, git: { isFound: true, hasName: true, hasEmail: true }, installing: null });
      expect(found.plugins.map((p) => [p.name, p.state])).toEqual([["selo-flow", "ready"], ["selo-feed", "ready"]]);
      expect(ctx.prerequisites.commands).toEqual([]);
    });

    it("tells Claude Code and git's identity missing", async () => {
      // Arrange
      ctx.prerequisites.answerClaude(false);
      ctx.prerequisites.answerGit({ hasEmail: false });

      // Act
      const found = await read();

      // Assert
      expect(found).toMatchObject({ isClaudeFound: false, git: { isFound: true, hasName: true, hasEmail: false } });
    });

    it("reads git's identity in the add's folder once it exists, never in one relative to the API", async () => {
      // Arrange
      const folder = ctx.code.folder("app");

      // Act
      for (const path of [folder, join(folder, "absent"), "src", undefined]) await read(path);

      // Assert
      expect(ctx.prerequisites.identityFolders).toEqual([folder, null, null, null]);
    });

    it("reads git's identity outside any project for a path the system refuses", async () => {
      // Act
      await read(join(ctx.code.dir, "a\0b"));

      // Assert
      expect(ctx.prerequisites.identityFolders).toEqual([null]);
    });

    it("says git could not read its configuration, no identity told missing", async () => {
      // Arrange
      ctx.prerequisites.answerGit(() => {
        throw new AppError(502, "git_failed", "git could not read its configuration");
      });

      // Act
      const res = await request(ctx.app).get("/v1/prerequisites");

      // Assert
      expect(refusalOf(res)).toEqual([502, "git_failed"]);
    });

    it("counts a plugin installed for a project alone as missing, one switched off as disabled, a fork's as installed while on", async () => {
      // Arrange
      ctx.seed.plugins(JSON.stringify({ plugins: { "selo-flow@selo": [{ scope: "project", projectPath: ctx.code.dir, version: "3.29.0" }], "selo-feed@selo": [{ scope: "user", version: "3.15.3" }] } }));
      ctx.settings.write(JSON.stringify({ enabledPlugins: { "selo-flow@selo": true, "selo-feed@selo": false } }));

      // Act, Assert
      expect((await read()).plugins.map((p) => p.state)).toEqual(["missing", "disabled"]);

      // Arrange
      ctx.seed.plugins(JSON.stringify({ plugins: { "selo-flow@fork": [{ scope: "user", version: "3.29.0" }], "selo-feed@selo": [{ scope: "user", version: "3.15.3" }] } }));
      ctx.settings.write(JSON.stringify({ enabledPlugins: { "selo-flow@fork": true } }));

      // Act, Assert
      expect((await read()).plugins.map((p) => p.state)).toEqual(["ready", "disabled"]);

      // Arrange: the fork off, which an installation from « selo » would not enable again
      ctx.settings.write(JSON.stringify({ enabledPlugins: { "selo-flow@fork": false } }));

      // Act, Assert
      expect((await read()).plugins.map((p) => p.state)).toEqual(["missing", "disabled"]);
    });

    it.each<[string, () => void]>([
      ["no list of plugins", () => ctx.seed.plugins("")],
      ["a list of plugins half-written", () => ctx.seed.plugins('{"plugins": {')],
      ["no settings", () => ctx.settings.write("")],
      ["settings that are no JSON object", () => ctx.settings.write("[1]")],
    ])("reads %s as not installed", async (_, breakFile) => {
      // Arrange
      ctx.prerequisites.install("selo-flow");
      breakFile();

      // Act, Assert
      expect(await stateOf("selo-flow")).toBe("missing");
    });

    it("gives the source and the commands an installation would run, the marketplace known or not", async () => {
      // Act
      const unknown = await read();
      ctx.prerequisites.marketplaces({ selo: { source: { source: "github", repo: "someone/selo" } } });
      const known = await read();

      // Assert
      expect(unknown.marketplace).toEqual({ source: mainCheckout(), isKnown: false });
      expect(unknown.plugins[0]?.commands).toEqual([`claude plugin marketplace add ${/\s/.test(mainCheckout()) ? `"${mainCheckout()}"` : mainCheckout()}`, "claude plugin install selo-flow@selo --scope user"]);
      expect(known.marketplace).toEqual({ source: "someone/selo", isKnown: true });
      expect(known.plugins[1]?.commands).toEqual(["claude plugin install selo-feed@selo --scope user"]);
    });
  });

  describe("POST /v1/prerequisites/plugins/{name}/install", () => {
    it("adds the main checkout as the marketplace when none is known, then installs", async () => {
      // Arrange
      ctx.prerequisites.answerCommand(installing);

      // Act
      const res = await install("selo-flow");

      // Assert
      expect(res.status).toBe(204);
      expect(ctx.prerequisites.commands).toEqual([["marketplace", "add", mainCheckout()], INSTALL_FLOW]);
      expect(await stateOf("selo-flow")).toBe("ready");
    });

    it("adds the main checkout, never the worktree the API runs from", async () => {
      // Arrange
      const inWorktree = await createTestContext({ seloOpsRoot: "selo-ops/.claude/worktrees/due-date" });

      // Act
      const res = await request(inWorktree.app).get("/v1/prerequisites");

      // Assert
      expect(prerequisitesSchema.parse(res.body).marketplace.source).toBe(join(inWorktree.code.dir, "selo-ops"));
    });

    it.each<[string, (elsewhere: string) => object]>([
      ["another folder", (path) => ({ source: "directory", path })],
      ["a repository", () => ({ source: "github", repo: "someone/selo" })],
      ["a source it cannot read", () => ({ kind: "later" })],
    ])("never replaces a marketplace known from %s", async (_, sourceOf) => {
      // Arrange
      const elsewhere = mkdtempSync(join(tmpdir(), "selo-ops-marketplace-"));
      ctx.prerequisites.marketplaces({ selo: { source: sourceOf(elsewhere) } });
      ctx.prerequisites.answerCommand(installing);

      // Act
      const res = await install("selo-flow");

      // Assert
      expect(res.status).toBe(204);
      expect(ctx.prerequisites.commands).toEqual([INSTALL_FLOW]);
    });

    it("adds the main checkout when the known marketplace's folder is gone", async () => {
      // Arrange
      const gone = mkdtempSync(join(tmpdir(), "selo-ops-marketplace-"));
      rmSync(gone, { recursive: true });
      ctx.prerequisites.marketplaces({ selo: { source: { source: "directory", path: gone } } });
      ctx.prerequisites.answerCommand(installing);

      // Act
      const res = await install("selo-flow");

      // Assert
      expect(res.status).toBe(204);
      expect(ctx.prerequisites.commands).toEqual([["marketplace", "add", mainCheckout()], INSTALL_FLOW]);
    });

    it("enables a plugin installed but off, and runs nothing for one already there", async () => {
      // Arrange
      ctx.prerequisites.marketplaces({ selo: { source: { source: "github", repo: "someone/selo" } } });
      ctx.prerequisites.install("selo-flow");
      ctx.settings.write(JSON.stringify({ enabledPlugins: { "selo-flow@selo": false } }));
      ctx.prerequisites.answerCommand(installing);

      // Act
      const first = await install("selo-flow");
      const again = await install("selo-flow");

      // Assert
      expect([first.status, again.status]).toEqual([204, 204]);
      expect(ctx.prerequisites.commands).toEqual([INSTALL_FLOW]);
    });

    it("stops at a marketplace refused, with Claude Code's message", async () => {
      // Arrange
      ctx.prerequisites.answerCommand(() => ended(1, "Marketplace file not found\n"));

      // Act
      const res = await install("selo-flow");

      // Assert
      expect(refusalOf(res)).toEqual([502, "marketplace_add_failed"]);
      expect((res.body as ProblemDetails).detail).toBe("Marketplace file not found");
      expect(ctx.prerequisites.commands).toHaveLength(1);
    });

    it("stops at a marketplace that is not added in time", async () => {
      // Arrange
      ctx.prerequisites.answerCommand(() => Promise.reject(new ClaudeProcessError("timeout", null)));

      // Act
      const res = await install("selo-flow");

      // Assert
      expect(refusalOf(res)).toEqual([504, "install_timeout"]);
      expect(ctx.prerequisites.commands).toEqual([["marketplace", "add", mainCheckout()]]);
    });

    it.each<[string, () => Promise<ClaudeRun>, number, string, string]>([
      ["an installation refused", () => ended(1, "", "Plugin not found in marketplace"), 502, "plugin_install_failed", "Plugin not found in marketplace"],
      ["an exit 0 with nothing installed", () => ended(0), 502, "plugin_install_failed", "not installed and enabled"],
      ["a timeout", () => Promise.reject(new ClaudeProcessError("timeout", null)), 504, "install_timeout", "did not return in time"],
      ["Claude Code not found", () => Promise.reject(new ClaudeProcessError("missing-binary", "spawn claude ENOENT")), 502, "claude_not_found", "ENOENT"],
      ["a program that does not start", () => Promise.reject(new ClaudeProcessError("spawn-failed", "EPERM")), 502, "plugin_install_failed", "EPERM"],
    ])("says %s, then installs when tried again", async (_, outcome, status, code, detail) => {
      // Arrange
      ctx.prerequisites.marketplaces({ selo: { source: { source: "github", repo: "someone/selo" } } });
      ctx.prerequisites.answerCommand(outcome);

      // Act
      const failed = await install("selo-flow");
      ctx.prerequisites.answerCommand(installing);
      const retried = await install("selo-flow");

      // Assert
      expect(refusalOf(failed)).toEqual([status, code]);
      expect((failed.body as ProblemDetails).detail).toContain(detail);
      expect(retried.status).toBe(204);
    });

    it("succeeds when the plugin is there and enabled, whatever the exit code", async () => {
      // Arrange
      ctx.prerequisites.marketplaces({ selo: { source: { source: "github", repo: "someone/selo" } } });
      ctx.prerequisites.answerCommand(async (args) => {
        await installing(args);
        return ended(1, "a warning");
      });

      // Act, Assert
      expect((await install("selo-flow")).status).toBe(204);
    });

    it("runs one at a time, the one running told", async () => {
      // Arrange
      ctx.prerequisites.marketplaces({ selo: { source: { source: "github", repo: "someone/selo" } } });
      let finish = () => {};
      ctx.prerequisites.answerCommand((args) => new Promise((resolve) => (finish = () => void installing(args).then(resolve))));

      // Act
      const first = install("selo-flow").then((res) => res);
      await vi.waitFor(() => expect(ctx.prerequisites.commands).toHaveLength(1));
      const [other, same] = [await install("selo-feed"), await install("selo-flow")];
      const meanwhile = (await read()).installing;
      finish();
      const firstRes = await first;

      // Assert
      expect([refusalOf(other), refusalOf(same)]).toEqual([[409, "install_running"], [409, "install_running"]]);
      expect(meanwhile).toBe("selo-flow");
      expect(firstRes.status).toBe(204);
      expect((await read()).installing).toBeNull();
      expect(ctx.prerequisites.commands).toEqual([INSTALL_FLOW]);
    });

    it("refuses another plugin, no Origin and a foreign one, running nothing", async () => {
      // Act
      const other = await install("some-plugin");
      const noOrigin = await request(ctx.app).post("/v1/prerequisites/plugins/selo-flow/install");
      const foreign = await request(ctx.app).post("/v1/prerequisites/plugins/selo-flow/install").set("Origin", "https://evil.example");

      // Assert
      expect([other.status, noOrigin.status, foreign.status]).toEqual([400, 403, 403]);
      expect(ctx.prerequisites.commands).toEqual([]);
    });
  });

  it("gives the agents no tool that installs a plugin or turns « Lancer les sessions en CLI » on", () => {
    // Act
    const named = AGENT_TOOLS.filter((t) => /install|plugin|prerequisite|setting|cli_?launch/i.test(`${t.name} ${Object.keys(t.input.shape).join(" ")}`));

    // Assert
    expect(named).toEqual([]);
  });
});
