import { statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { ClaudeProcessError } from "../../shared/claude.js";
import { AppError, ConflictError, type ProblemDetails } from "../../shared/errors.js";
import { MARKETPLACE, type SeloPluginReader } from "./prerequisites.plugins.js";
import { SELO_PLUGIN_NAMES, type Prerequisites, type SeloPluginName } from "./prerequisites.schema.js";
import type { GitIdentity, PrerequisiteTools } from "./prerequisites.tools.js";

class PrerequisitesMissingError extends ConflictError {
  // `git`: given when only the folder just initialised tells it, which a read made afterwards cannot.
  constructor(missing: string[], readonly git?: GitIdentity) {
    super("prerequisites_missing", `Missing on this machine: ${missing.join(", ")}`);
  }

  override toProblemDetails(): ProblemDetails {
    return { ...super.toProblemDetails(), ...(this.git === undefined ? {} : { git: this.git }) };
  }
}

const gitLacks = (git: GitIdentity): string[] => (git.isFound ? [...(git.hasName ? [] : ["git user.name"]), ...(git.hasEmail ? [] : ["git user.email"])] : ["git"]);

// `project` BR-67, BR-68: what an add needs on this machine, and a selo plugin installed on the person's click.
export function createPrerequisiteService({ tools, plugins }: { tools: PrerequisiteTools; plugins: SeloPluginReader }) {
  let installing: SeloPluginName | null = null;

  const marketplaceArgsOf = (source: string) => ["marketplace", "add", source];
  const installArgsOf = (name: SeloPluginName) => ["install", `${name}@${MARKETPLACE}`, "--scope", "user"];
  const shown = (args: string[]) => ["claude", "plugin", ...args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg))].join(" ");

  // The add's folder once it exists, never one relative to the API's own checkout.
  const existing = (path: string | undefined): string | null => {
    try {
      return path !== undefined && isAbsolute(path) && statSync(path).isDirectory() ? path : null;
    } catch {
      // Absent, or a path the system refuses (an unreachable share, a null byte).
      return null;
    }
  };

  async function read(path?: string): Promise<Prerequisites> {
    const [isClaudeFound, git] = await Promise.all([tools.hasClaude(), tools.gitIdentity(existing(path))]);
    const marketplace = plugins.marketplace();
    const commandsOf = (name: SeloPluginName) => [...(marketplace.isKnown ? [] : [marketplaceArgsOf(marketplace.source)]), installArgsOf(name)].map(shown);
    return { isClaudeFound, plugins: SELO_PLUGIN_NAMES.map((name) => ({ name, state: plugins.stateOf(name), commands: commandsOf(name) })), marketplace, git, installing };
  }

  // Refused before the add writes anything. « Lancer les sessions en CLI » is the launch's own check (`cli_launch_off`).
  async function assertMet(need: "setup" | "rescan", folder: string): Promise<void> {
    const missing: string[] = [];
    if (need === "rescan") {
      if (plugins.stateOf("selo-feed") !== "ready") missing.push("selo-feed");
    } else {
      const { isClaudeFound, plugins: found, git } = await read(folder);
      if (!isClaudeFound) missing.push("Claude Code");
      missing.push(...found.filter((p) => p.state !== "ready").map((p) => p.name));
      missing.push(...gitLacks(git));
    }
    if (missing.length > 0) throw new PrerequisitesMissingError(missing);
  }

  // Once the add made `folder` a repository: git then tells an identity given by folder or branch, only assumed before.
  async function assertIdentity(folder: string): Promise<void> {
    const git = await tools.gitIdentity(folder);
    const missing = gitLacks(git);
    if (missing.length > 0) throw new PrerequisitesMissingError(missing, git);
  }

  // Null once the command ended well; else the refusal, with Claude Code's own message.
  async function failureOf(args: string[], code: string): Promise<AppError | null> {
    try {
      const { exitCode, stdout, stderr } = await tools.runPluginCommand(args);
      return exitCode === 0 ? null : new AppError(502, code, stderr.trim() || stdout.trim() || `${shown(args)} ended with code ${String(exitCode)}`);
    } catch (error) {
      if (!(error instanceof ClaudeProcessError)) throw error;
      if (error.code === "timeout") return new AppError(504, "install_timeout", `${shown(args)} did not return in time`);
      return new AppError(502, error.code === "missing-binary" ? "claude_not_found" : code, error.message);
    }
  }

  async function installFrom(name: SeloPluginName): Promise<void> {
    if (plugins.stateOf(name) === "ready") return;
    const { source, isKnown } = plugins.marketplace();
    const refused = isKnown ? null : await failureOf(marketplaceArgsOf(source), "marketplace_add_failed");
    if (refused !== null) throw refused;
    const failure = await failureOf(installArgsOf(name), "plugin_install_failed");
    // What is there afterwards says whether it worked, not the exit code.
    if (plugins.stateOf(name) !== "ready") throw failure ?? new AppError(502, "plugin_install_failed", `Claude Code reported no error, but ${name} is not installed and enabled`);
  }

  // `project` BR-68: reached by the page's click alone (`requireOrigin`), never by a launch nor a tool; one at a time.
  async function install(name: SeloPluginName): Promise<void> {
    if (installing !== null) throw new ConflictError("install_running", `${installing} is being installed`);
    installing = name;
    try {
      await installFrom(name);
    } finally {
      installing = null;
    }
  }

  return { read, assertMet, assertIdentity, install };
}

export type PrerequisiteService = ReturnType<typeof createPrerequisiteService>;
