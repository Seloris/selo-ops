import { AppError, ConflictError, type ProblemDetails } from "../../shared/errors.js";
import { gitCommonDir } from "./projects.home.js";
import { isBaseCheckout } from "./projects.instance.js";
import { BRANCH } from "./projects.landed.js";
import { pathKey } from "./projects.landings.js";
import { git as localGit } from "./projects.onbase.js";
import { quietEnvOf, runRemoteGit } from "./projects.push.git.js";
import { pushRefusalOf, shownAddressOf, withoutCredentials } from "./projects.push.messages.js";
import type { ProjectScanner } from "./projects.scanner.js";
import type { PushPreview, PushRequest, PushResult, PushState } from "./projects.schema.js";
import type { ProjectService } from "./projects.service.js";

// Which pushes an API may do, given by its entry point, never a default. `base-checkout`: Selo Ops' own base checkout alone
// (`project` BR-81). `local-only` (the tests, the demo): git refuses any remote but a folder of this machine.
export interface PushReach {
  reach: "base-checkout" | "local-only";
  // 30 s to ask the remote, 4 minutes to push, unless a test says otherwise.
  askTimeoutMs?: number;
  pushTimeoutMs?: number;
}

const ASK_TIMEOUT_MS = 30_000;
const PUSH_TIMEOUT_MS = 4 * 60_000;
const COMMITS_SHOWN = 200;

// `workbench` FR-88: a refusal with the remote's, the hook's or git's own last lines.
class PushRefusedError extends AppError {
  constructor(status: number, code: string, message: string, private readonly pushOutput: string[]) {
    super(status, code, message);
  }

  override toProblemDetails(): ProblemDetails {
    return { ...super.toProblemDetails(), ...(this.pushOutput.length === 0 ? {} : { pushOutput: this.pushOutput }) };
  }
}

type Reason = NonNullable<PushState["reason"]>;
type Blocked = { reason: Reason; detail: string | null };
// What git says of the base branch without asking the remote; `address` as git uses it, never answered.
interface Branch {
  head: string;
  remote: string;
  address: string;
  // The commits to push as the remote was last known here.
  count: number;
  config: ReadonlyMap<string, string>;
}

// A partial clone never fetches the object it lacks: these reads reach no network.
const git = (root: string, args: string[]) => localGit(root, args, { GIT_NO_LAZY_FETCH: "1" });

const blocked = (reason: Reason, detail: string | null = null): Blocked => ({ reason, detail });

// The commits none of the remote's branches known here holds, its own stale one aside.
const notOnRemote = (remote: string, branch: string) => ["--not", `--exclude=${remote}/${branch}`, `--remotes=${remote}`];

async function readBranch(root: string, branch: string): Promise<Branch | Blocked> {
  if (!BRANCH.test(branch)) return blocked("branch_missing");
  const ref = `refs/heads/${branch}`;
  const [listed, refs] = await Promise.all([git(root, ["config", "--null", "--list"]), git(root, ["for-each-ref", "--format=%(refname) %(objectname)", ref, "refs/remotes"])]);
  if (!listed.isOk || !refs.isOk) return blocked("git_failed", withoutCredentials(listed.isOk ? refs.err : listed.err, null));
  // The last value of a key wins, as git reads it.
  const config = new Map(listed.out.split("\0").map((entry): [string, string] => {
    const end = entry.indexOf("\n");
    return end === -1 ? [entry, ""] : [entry.slice(0, end), entry.slice(end + 1)];
  }));
  const commits = new Map(refs.out.split(/\r?\n/).map((l) => l.split(" ")).map(([name = "", sha = ""]): [string, string] => [name, sha]));
  const head = commits.get(ref);
  if (head === undefined) return blocked("branch_missing");
  // `.`: the branch tracks another local one, no remote.
  const tracked = config.get(`branch.${branch}.remote`);
  const isTracking = tracked !== undefined && tracked !== ".";
  const merge = config.get(`branch.${branch}.merge`);
  if (isTracking && merge !== undefined && merge !== ref) return blocked("upstream_other_name", merge.replace(/^refs\/heads\//, ""));
  const remote = isTracking ? tracked : "origin";
  if (!config.has(`remote.${remote}.url`) && !config.has(`remote.${remote}.pushurl`)) return blocked("no_remote");
  const urls = await git(root, ["remote", "get-url", "--push", "--all", "--", remote]);
  if (!urls.isOk) return blocked("git_failed", withoutCredentials(urls.err, null));
  const [address = "", ...others] = urls.out.split(/\r?\n/).filter((l) => l !== "");
  if (others.length > 0) return blocked("git_failed", `The remote ${remote} has several push addresses`);
  const known = commits.get(`refs/remotes/${remote}/${branch}`);
  const count = await git(root, ["rev-list", "--count", head, ...(known === undefined ? notOnRemote(remote, branch) : [`^${known}`])]);
  if (!count.isOk) return blocked("git_failed", withoutCredentials(count.err, address));
  return { head, remote, address, count: Number(count.out.trim()), config };
}

const REASONS: Record<Reason, string> = {
  push_unavailable: "Only the Selo Ops of its base checkout pushes",
  no_remote: "The base branch has no remote repository",
  branch_missing: "The base branch is not a local branch",
  upstream_other_name: "The base branch tracks a branch of another name",
  nothing_to_push: "The remote already holds the base branch",
  git_failed: "git failed",
};
const refusalOf = ({ reason, detail }: Blocked) =>
  reason === "git_failed" ? new PushRefusedError(502, reason, detail ?? REASONS[reason], detail === null ? [] : [detail]) : new ConflictError(reason, detail === null ? REASONS[reason] : `${REASONS[reason]}: ${detail}`);

// `workbench` FR-86 to FR-88, `project` BR-80 to BR-82: a project's base branch pushed at the commit the person confirmed.
export function createProjectPushService({
  projects,
  isLandingRunning,
  scanner,
  ownRoot,
  reach: { reach, askTimeoutMs = ASK_TIMEOUT_MS, pushTimeoutMs = PUSH_TIMEOUT_MS },
}: {
  projects: Pick<ProjectService, "baseOf">;
  // `session` BR-49: a landing session of the project running or starting.
  isLandingRunning: (projectId: string) => Promise<boolean>;
  scanner: ProjectScanner;
  // Selo Ops' own checkout.
  ownRoot: string;
  reach: PushReach;
}) {
  // The repositories a push runs in, whoever waits for its answer.
  const running = new Set<string>();
  const targetOf = (projectId: string) => {
    const { root, baseBranch } = projects.baseOf(projectId);
    return { root, branch: baseBranch ?? "main", key: pathKey(gitCommonDir(root) ?? root) };
  };
  const isAvailable = () => reach === "local-only" || isBaseCheckout(ownRoot);
  const envOf = (config: ReadonlyMap<string, string>) => quietEnvOf({ env: process.env, config, isLocalOnly: reach === "local-only" });
  const refuseWhileLanding = async (projectId: string) => {
    if (await isLandingRunning(projectId)) throw new ConflictError("landing_running", "A landing session of this project is running");
  };
  const refused = (run: { stdout: string; stderr: string; isPush: boolean }, address: string) => {
    const { code, output } = pushRefusalOf({ ...run, address });
    return new PushRefusedError(code === "remote_ahead" ? 409 : 502, code, output.at(-1) ?? "git failed", output);
  };

  // What a push would send now, the remote asked: no fetch, no ref written.
  const planOf = async (root: string, branch: string) => {
    if (!isAvailable()) throw refusalOf(blocked("push_unavailable"));
    const read = await readBranch(root, branch);
    if ("reason" in read) throw refusalOf(read);
    const { head, remote, address, config } = read;
    const asked = await runRemoteGit({ cwd: root, args: ["ls-remote", "--heads", "--", address], env: envOf(config), timeoutMs: askTimeoutMs });
    if (asked.isTimedOut) throw new PushRefusedError(502, "remote_unreachable", "The remote did not answer in time", []);
    if (!asked.isOk) throw refused({ stdout: "", stderr: asked.stderr, isPush: false }, address);
    const heads = new Map(asked.stdout.split(/\r?\n/).filter((l) => l !== "").map((l) => l.split("\t")).map(([sha = "", name = ""]): [string, string] => [name, sha]));
    const remoteCommit = heads.get(`refs/heads/${branch}`) ?? null;
    if (remoteCommit === head) throw refusalOf(blocked("nothing_to_push"));
    // A commit unknown here fails as one that is no ancestor does.
    if (remoteCommit !== null && !(await git(root, ["merge-base", "--is-ancestor", remoteCommit, head])).isOk) throw new ConflictError("remote_ahead", "The remote has commits the base branch lacks");
    const range = [head, ...(remoteCommit !== null ? [`^${remoteCommit}`] : heads.size === 0 ? [] : notOnRemote(remote, branch))];
    const [count, log] = await Promise.all([git(root, ["rev-list", "--count", ...range]), git(root, ["log", `--max-count=${String(COMMITS_SHOWN)}`, "--no-show-signature", "--no-color", "--encoding=UTF-8", "--format=%h%x09%s", ...range])]);
    if (!count.isOk || !log.isOk) throw refusalOf(blocked("git_failed", withoutCredentials(count.isOk ? log.err : count.err, address)));
    const total = Number(count.out.trim());
    if (total === 0) throw refusalOf(blocked("nothing_to_push"));
    const commits = log.out.split(/\r?\n/).filter((l) => l !== "").map((l) => ({ shortSha: l.slice(0, l.indexOf("\t")), subject: l.slice(l.indexOf("\t") + 1) }));
    const preview: PushPreview = { branch, commit: head, remote, address: shownAddressOf(address), remoteCommit, count: total, commits };
    return { preview, address, config };
  };

  return {
    // No network: the count against what the remote was last known to hold.
    async state(projectId: string): Promise<PushState> {
      const { root, branch, key } = targetOf(projectId);
      const own = { branch, isRunning: running.has(key) };
      const read = isAvailable() ? await readBranch(root, branch) : blocked("push_unavailable");
      if ("reason" in read) return { ...own, remote: null, count: null, ...read };
      return { ...own, remote: read.remote, count: read.count, reason: read.count === 0 ? "nothing_to_push" : null, detail: null };
    },

    async preview(projectId: string): Promise<PushPreview> {
      const { root, branch } = targetOf(projectId);
      return (await planOf(root, branch)).preview;
    },

    // What the person was shown, compared with a fresh read and never used as given.
    async push(projectId: string, shown: PushRequest): Promise<PushResult> {
      const { root, branch, key } = targetOf(projectId);
      if (running.has(key)) throw new ConflictError("push_running", "Another push of this project is running");
      running.add(key);
      try {
        await refuseWhileLanding(projectId);
        const { preview, address, config } = await planOf(root, branch);
        const { commit, remote, remoteCommit, count } = preview;
        if (shown.branch !== branch || shown.commit !== commit || shown.remote !== remote || shown.address !== preview.address || shown.remoteCommit !== remoteCommit) {
          throw new ConflictError("push_changed", "The branch or its remote changed since it was shown");
        }
        // The remote takes a while: a landing started meanwhile writes this branch.
        await refuseWhileLanding(projectId);
        // The one push of Selo Ops: this commit onto this branch, whatever git's configuration adds or forces (a mirror).
        const options = ["--porcelain", "--no-force", "--no-follow-tags", "--recurse-submodules=no", "--no-signed"];
        const run = await runRemoteGit({ cwd: root, args: ["-c", `remote.${remote}.mirror=false`, "push", ...options, "--", remote, `${commit}:refs/heads/${branch}`], env: envOf(config), timeoutMs: pushTimeoutMs });
        if (run.isTimedOut) throw new PushRefusedError(504, "push_timeout", "The push did not end in time and was stopped: it may have gone through", []);
        if (!run.isOk) throw refused({ ...run, isPush: true }, address);
        // The project's « commits non poussés » (`projects` FR-02, FR-05); the push is done whatever the scan does.
        await scanner.scan(root).catch((error: unknown) => console.warn(`rescan after the push of ${projectId} failed:`, error instanceof Error ? error.message : error));
        return { branch, remote, count };
      } finally {
        running.delete(key);
      }
    },
  };
}

export type ProjectPushService = ReturnType<typeof createProjectPushService>;
