import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { expect } from "vitest";
import { type PushPreview, pushPreviewSchema, pushStateSchema } from "../../src/features/projects/projects.schema.js";
import { buildExportSheet, buildProjectFile, rootKeyOf } from "../factories.js";
import { type createTestContext, initRepository } from "../setup.js";

type Context = Awaited<ReturnType<typeof createTestContext>>;

const slash = (path: string) => path.replace(/\\/g, "/");
export const ORIGIN = "http://localhost:5173";

// `project` BR-80 to BR-82 on temporary repositories, whose remote is a bare one beside them made by cloning: a push runs
// through the API under test alone.
export function newProject(ctx: Context, name = "ledger", { withRemote = true, baseBranch = "main" }: { withRemote?: boolean; baseBranch?: string } = {}) {
  const root = slash(ctx.code.folder(name));
  const remote = `${root}-remote.git`;
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const inRemote = (...args: string[]) => execFileSync("git", args, { cwd: remote, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const commit = (subject: string) => {
    git("commit", "-q", "--allow-empty", "-m", subject);
    return git("rev-parse", "HEAD");
  };
  initRepository(root);
  const start = commit("chore: start");
  if (baseBranch !== "main") git("switch", "-q", "-c", baseBranch);
  if (withRemote) {
    git("clone", "-q", "--bare", root, remote);
    git("remote", "add", "origin", remote);
    git("fetch", "-q", "origin");
  }
  ctx.seed.project(buildProjectFile({ root, baseBranch, sheets: [buildExportSheet()] }));
  const id = rootKeyOf(root);
  const path = `/v1/projects/${id}/push`;
  const preview = async (): Promise<PushPreview> => {
    const res = await request(ctx.app).get(`${path}/preview`);
    expect(res.body).toMatchObject({ commit: expect.any(String) as string });
    return pushPreviewSchema.parse(res.body);
  };
  const push = (body: object) => request(ctx.app).post(path).set("Origin", ORIGIN).send(body);
  return {
    root, remote, id, start, git, inRemote, commit, path, preview, push,
    state: async () => pushStateSchema.parse((await request(ctx.app).get(path).expect(200)).body),
    asked: () => request(ctx.app).get(`${path}/preview`),
    // What the person confirms: the window's own values.
    shown: async () => {
      const { branch, commit: sha, remote: name_, address, remoteCommit } = await preview();
      return { branch, commit: sha, remote: name_, address, remoteCommit };
    },
    refsOfRemote: () => inRemote("for-each-ref", "--format=%(refname) %(objectname)"),
    remoteHead: (branch = "main") => inRemote("rev-parse", `refs/heads/${branch}`),
    // A commit the project does not know, made in the remote itself.
    commitInRemote: (parent: string, branch = "main") => {
      const sha = inRemote("-c", "user.name=Other", "-c", "user.email=other@example.com", "commit-tree", "-p", parent, "-m", "feat: elsewhere", `${parent}^{tree}`);
      inRemote("update-ref", `refs/heads/${branch}`, sha);
      return sha;
    },
    hook: (folder: string, name_: string, script: string) => {
      mkdirSync(join(folder, "hooks"), { recursive: true });
      writeFileSync(join(folder, "hooks", name_), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    },
  };
}

// A selo-feed whose scan leaves a mark in the export's folder.
export function markingSeloFeed(): string {
  const path = mkdtempSync(join(tmpdir(), "selo-ops-selo-feed-"));
  mkdirSync(join(path, "scripts"));
  writeFileSync(join(path, "scripts", "ops.mjs"), `import { writeFileSync } from "node:fs";\nimport { join } from "node:path";\nwriteFileSync(join(process.argv[3], "scanned.txt"), "yes");\n`);
  return path;
}
