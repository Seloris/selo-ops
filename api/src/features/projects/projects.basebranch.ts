import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AppError, ConflictError, ValidationError } from "../../shared/errors.js";
import type { GitDiffReader } from "../sessions/sessions.git.js";
import { BRANCH } from "./projects.journal.js";
import { baseBranchOf, MANIFEST_FILE, withBaseBranch } from "./projects.manifest.js";
import type { BaseBranchResponse } from "./projects.schema.js";
import type { ProjectService } from "./projects.service.js";

// `workbench` FR-58, `project` BR-15: the project's base branch, the `base_branch` key of its base checkout's manifest,
// chosen among the repository's local branches; written there, never committed.
export function createBaseBranchService({
  projects,
  git,
  isLandingRunning,
}: {
  projects: Pick<ProjectService, "baseOf">;
  git: Pick<GitDiffReader, "localBranches" | "fileAt">;
  // `session` BR-49: a landing session of the project running or starting.
  isLandingRunning: (projectId: string) => Promise<boolean>;
}) {
  const manifestOf = (root: string) => {
    try {
      return readFileSync(join(root, MANIFEST_FILE), "utf8");
    } catch {
      throw new ConflictError("manifest_missing", `No readable ${MANIFEST_FILE} in ${root}`);
    }
  };
  const answer = async (root: string, text: string): Promise<BaseBranchResponse> => {
    const branch = baseBranchOf(text);
    const committed = baseBranchOf(await git.fileAt(root, "HEAD", MANIFEST_FILE));
    return { branch, branches: await git.localBranches(root), isUncommitted: committed !== branch };
  };
  return {
    show: async (projectId: string): Promise<BaseBranchResponse> => {
      const { root } = projects.baseOf(projectId);
      return answer(root, manifestOf(root));
    },
    save: async (projectId: string, branch: string): Promise<BaseBranchResponse> => {
      const { root } = projects.baseOf(projectId);
      if (!BRANCH.test(branch) || !(await git.localBranches(root)).includes(branch)) throw new ValidationError({ "body.branch": ["Not a local branch of the checkout"] });
      if (await isLandingRunning(projectId)) throw new ConflictError("landing_running", "A landing session of this project is running");
      // Read, changed and written in one synchronous step: no await between the landing's check, the read and the write.
      const written = withBaseBranch(manifestOf(root), branch);
      const target = join(root, MANIFEST_FILE);
      const temp = `${target}.${randomUUID()}.tmp`;
      try {
        writeFileSync(temp, written);
        renameSync(temp, target);
      } catch (error) {
        rmSync(temp, { force: true });
        throw new AppError(500, "manifest_write_failed", error instanceof Error ? error.message : String(error));
      }
      return answer(root, written);
    },
  };
}

export type BaseBranchService = ReturnType<typeof createBaseBranchService>;
