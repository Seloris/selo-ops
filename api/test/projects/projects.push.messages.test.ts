import { describe, expect, it } from "vitest";
import { quietEnvOf } from "../../src/features/projects/projects.push.git.js";
import { pushRefusalOf, shownAddressOf, withoutCredentials } from "../../src/features/projects/projects.push.messages.js";

// `project` BR-82: what git and the hosts say, to the refusal the person reads; an address without credentials; the
// environment in which git asks for nothing.

const PUSH_FAILED = "error: failed to push some refs to 'https://example.com/a/b.git'";
const refOf = (summary: string) => `To https://example.com/a/b.git\n!\tabc:refs/heads/main\t${summary}\nDone\n`;

describe("pushRefusalOf", () => {
  it.each([
    ["GitHub, no credentials", "fatal: could not read Username for 'https://github.com': terminal prompts disabled", "credentials_refused"],
    ["GitHub, a wrong token", "remote: Invalid username or token. Password authentication is not supported for Git operations.\nfatal: Authentication failed for 'https://github.com/a/b.git/'", "credentials_refused"],
    ["GitHub, no write access", "remote: Permission to a/b.git denied to someone.\nfatal: unable to access 'https://github.com/a/b.git/': The requested URL returned error: 403", "credentials_refused"],
    ["GitHub, not found", "remote: Repository not found.\nfatal: repository 'https://github.com/a/b.git/' not found", "remote_unreachable"],
    ["GitLab, a wrong token", "remote: HTTP Basic: Access denied. The provided password or token is incorrect.\nfatal: Authentication failed for 'https://gitlab.com/a/b.git/'", "credentials_refused"],
    ["Azure DevOps, no contribute right", "remote: TF401027: You need the Git 'GenericContribute' permission to perform this action.\nfatal: unable to access 'https://dev.azure.com/a/_git/b/': The requested URL returned error: 403", "credentials_refused"],
    ["Git Credential Manager, silenced", "fatal: Cannot prompt because user interactivity has been disabled.\nfatal: could not read Username for 'https://dev.azure.com': terminal prompts disabled", "credentials_refused"],
    ["ssh, no key", "git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights", "credentials_refused"],
    ["ssh, an unknown host key", "Host key verification failed.\nfatal: Could not read from remote repository.", "remote_unreachable"],
    ["ssh, out of reach", "ssh: connect to host example.com port 22: Connection timed out\nfatal: Could not read from remote repository.", "remote_unreachable"],
    ["no network", "fatal: unable to access 'https://github.com/a/b.git/': Could not resolve host: github.com", "remote_unreachable"],
    ["a server down", "fatal: unable to access 'https://example.com/a/b.git/': The requested URL returned error: 503", "remote_unreachable"],
    ["a folder gone", "fatal: 'C:/gone.git' does not appear to be a git repository\nfatal: Could not read from remote repository.", "remote_unreachable"],
    ["a transport refused", "fatal: transport 'https' not allowed", "git_failed"],
    ["an unknown message", "fatal: something new", "git_failed"],
    ["nothing said", "", "git_failed"],
  ])("reads a failure before any ref: %s", (_name, stderr, code) => {
    expect(pushRefusalOf({ stdout: "", stderr, address: null, isPush: true }).code).toBe(code);
  });

  it.each([
    ["fetch first", "[rejected] (fetch first)", "", "remote_ahead"],
    ["non-fast-forward", "[rejected] (non-fast-forward)", "", "remote_ahead"],
    ["the remote moved meanwhile", "[remote rejected] (cannot lock ref 'refs/heads/main': is at a but expected b)", "", "remote_ahead"],
    ["GitHub, protected", "[remote rejected] (protected branch hook declined)", "remote: error: GH006: Protected branch update failed for refs/heads/main.", "branch_protected"],
    ["GitHub, a rule", "[remote rejected] (push declined due to repository rule violations)", "remote: error: GH013: Repository rule violations found for refs/heads/main.\nremote: - Changes must be made through a pull request.", "branch_protected"],
    ["GitHub, a secret in a commit", "[remote rejected] (push declined due to repository rule violations)", "remote: error: GH013: Repository rule violations found for refs/heads/main.\nremote: - Push cannot contain secrets", "push_rejected"],
    ["GitLab, protected", "[remote rejected] (pre-receive hook declined)", "remote: GitLab: You are not allowed to push code to protected branches on this project.", "branch_protected"],
    ["Azure DevOps, protected", "[remote rejected] (TF402455: Pushes to this branch are not permitted; you must use a pull request to update this branch.)", "", "branch_protected"],
    ["a hook of the remote", "[remote rejected] (pre-receive hook declined)", "remote: commit message without a ticket", "push_rejected"],
    ["no report", "[remote failure] (remote failed to report status)", "", "push_unconfirmed"],
  ])("reads a ref refused: %s", (_name, summary, remote, code) => {
    expect(pushRefusalOf({ stdout: refOf(summary), stderr: `${remote}\n${PUSH_FAILED}`, address: null, isPush: true }).code).toBe(code);
  });

  it("says a push the remote never confirmed may have gone through, with what git said of the connection", () => {
    const stdout = refOf("[remote failure] (remote failed to report status)");
    const cut = "remote: Processing\nsend-pack: unexpected disconnect while reading sideband packet\nfatal: the remote end hung up unexpectedly";
    expect(pushRefusalOf({ stdout, stderr: `${cut}\n${PUSH_FAILED}`, address: null, isPush: true })).toEqual({ code: "push_unconfirmed", output: cut.split("\n") });
    expect(pushRefusalOf({ stdout, stderr: PUSH_FAILED, address: null, isPush: true }).output).toEqual(["[remote failure] (remote failed to report status)"]);
  });

  it.each([
    ["https, the answer lost", "error: RPC failed; curl 56 Recv failure: Connection was reset\nsend-pack: unexpected disconnect while reading sideband packet\nfatal: the remote end hung up unexpectedly"],
    ["https, a gateway giving up", "error: RPC failed; HTTP 504 curl 22 The requested URL returned error: 504\nfatal: the remote end hung up unexpectedly"],
    ["ssh, closed meanwhile", "Connection to example.com closed by remote host.\nfatal: the remote end hung up unexpectedly"],
    ["ssh, reset meanwhile", "client_loop: send disconnect: Connection reset by peer"],
    ["cut while the commits went", "fatal: the remote end hung up unexpectedly\nfatal: early EOF"],
  ])("says a push cut with no ref reported may have gone through, not the same cut on asking: %s", (_name, stderr) => {
    expect(pushRefusalOf({ stdout: "", stderr, address: null, isPush: true })).toEqual({ code: "push_unconfirmed", output: stderr.split("\n") });
    expect(pushRefusalOf({ stdout: "", stderr, address: null, isPush: false }).code).toBe("remote_unreachable");
  });

  it("never takes git's own cut for the hook's refusal, even followed by its closing line", () => {
    const cut = "error: RPC failed; curl 55 Send failure: Connection was aborted\nfatal: the remote end hung up unexpectedly";
    expect(pushRefusalOf({ stdout: "", stderr: `${cut}\n${PUSH_FAILED}`, address: null, isPush: true })).toEqual({ code: "push_unconfirmed", output: cut.split("\n") });
  });

  it.each([
    ["host unknown", "fatal: unable to access 'https://example.com/a/b.git/': Could not resolve host: example.com", "remote_unreachable"],
    ["connection refused", "fatal: unable to access 'https://example.com/a/b.git/': Failed to connect to example.com port 443 after 3 ms: Couldn't connect to server", "remote_unreachable"],
    ["reset before the first answer", "fatal: unable to access 'https://example.com/a/b.git/': Recv failure: Connection was reset", "remote_unreachable"],
    ["host lost before the commits went", "error: RPC failed; curl 7 Failed to connect to example.com port 443\nfatal: the remote end hung up unexpectedly", "remote_unreachable"],
    ["ssh refused", "ssh: connect to host example.com port 22: Connection refused\nfatal: Could not read from remote repository.", "remote_unreachable"],
    ["ssh closed before any answer", "kex_exchange_identification: Connection closed by remote host\nfatal: Could not read from remote repository.", "remote_unreachable"],
    ["no right to write", "error: RPC failed; HTTP 403 curl 22 The requested URL returned error: 403\nfatal: the remote end hung up unexpectedly", "credentials_refused"],
  ])("says for itself a push that sent nothing: %s", (_name, stderr, code) => {
    expect(pushRefusalOf({ stdout: "", stderr, address: null, isPush: true }).code).toBe(code);
  });

  it("reads the project's own hook whatever its output says, and shows it without git's advice", () => {
    const stderr = `\u001b[31mtests failed\u001b[0m\nConnection refused by the test database\n${PUSH_FAILED}\nhint: see the note\n`;
    expect(pushRefusalOf({ stdout: "", stderr, address: null, isPush: true })).toEqual({ code: "hook_refused", output: ["tests failed", "Connection refused by the test database"] });
  });

  it("shows the remote's last lines, its progress and every secret left out", () => {
    const stderr = `remote: Resolving deltas: 100% (3/3)        \nremote: \nremote: denied for s3cret%21 at https://me:s3cret%21@example.com/a?token=x\nremote: s3cret! refused\n${PUSH_FAILED}`;
    expect(pushRefusalOf({ stdout: refOf("[remote rejected] (hook declined)"), stderr, address: "https://me:s3cret%21@example.com/a/b.git", isPush: true }).output).toEqual(["denied for *** at https://example.com/a", "*** refused"]);
  });
});

describe("a remote's address", () => {
  it.each([
    ["https://me:token@github.com/a/b.git", "https://github.com/a/b.git"],
    ["https://ghp_0123456789abcdef@github.com/a/b.git", "https://github.com/a/b.git"],
    ["https://org@dev.azure.com/org/p/_git/b", "https://dev.azure.com/org/p/_git/b"],
    ["https://example.com:8443/b.git?private_token=x#y", "https://example.com:8443/b.git"],
    ["https://me:p@ss@example.com/b.git", "https://example.com/b.git"],
    ["ssh://git:secret@example.com:22/a/b.git", "ssh://git@example.com:22/a/b.git"],
    ["ssh://git@example.com/a/b.git", "ssh://git@example.com/a/b.git"],
    ["git@github.com:a/b.git", "git@github.com:a/b.git"],
    ["C:/repos/what?/b.git", "C:/repos/what?/b.git"],
    ["helper::https://user:secret@host/x?token=y", "helper::https://host/x"],
    ["codecommit::eu-west-1://profile@repo", "codecommit::eu-west-1://profile@repo"],
    ["ext::ssh -i key host %S /x", "ext::ssh -i key host %S /x"],
    ["file:///C:/repos/b.git", "file:///C:/repos/b.git"],
  ])("shows %s as %s", (address, shown) => {
    expect(shownAddressOf(address)).toBe(shown);
  });

  it("removes a token given as the user name, and keeps an ordinary name", () => {
    expect(withoutCredentials("bad ghp_0123456789abcdef", "https://ghp_0123456789abcdef@github.com/a")).toBe("bad ***");
    expect(withoutCredentials("denied to me", "https://me@github.com/a")).toBe("denied to me");
    expect(withoutCredentials("bad ghp_0123456789abcdef, x-oauth-basic", "https://ghp_0123456789abcdef:x-oauth-basic@github.com/a")).toBe("bad ***, ***");
    expect(withoutCredentials("bad ghp_0123456789abcdef", "https://ghp_0123456789abcdef:@github.com/a")).toBe("bad ***");
    expect(withoutCredentials("denied to me: s3cret", "https://me:s3cret@github.com/a")).toBe("denied to me: ***");
  });

  it("removes the secrets of an address a remote helper takes", () => {
    expect(withoutCredentials("bad s3cret at helper::https://me:s3cret@host/x", "helper::https://me:s3cret@host/x")).toBe("bad *** at helper::https://host/x");
  });
});

describe("quietEnvOf", () => {
  const sshOf = (env: NodeJS.ProcessEnv, config: [string, string][] = []) => quietEnvOf({ env, config: new Map(config), isLocalOnly: false }).GIT_SSH_COMMAND;

  it("turns off every prompt, whatever the API was started with", () => {
    const env = quietEnvOf({ env: { PATH: "p", GIT_ASKPASS: "code-askpass", SSH_ASKPASS: "ksshaskpass", GIT_TERMINAL_PROMPT: "1", GCM_INTERACTIVE: "always", CLAUDECODE: "1" }, config: new Map(), isLocalOnly: false });
    expect(env).toMatchObject({ PATH: "p", GIT_ASKPASS: "", SSH_ASKPASS: "", SSH_ASKPASS_REQUIRE: "never", GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", LC_ALL: "C" });
    expect(env).not.toHaveProperty("GIT_ALLOW_PROTOCOL");
    expect(env).not.toHaveProperty("CLAUDECODE");
  });

  it("lets git reach folders alone in « local only »", () => {
    expect(quietEnvOf({ env: { GIT_ALLOW_PROTOCOL: "https" }, config: new Map(), isLocalOnly: true }).GIT_ALLOW_PROTOCOL).toBe("file");
  });

  it("adds the batch mode to the person's own ssh command, in git's order", () => {
    expect(sshOf({})).toBe("ssh -o BatchMode=yes");
    expect(sshOf({ GIT_SSH: "C:\\it's\\ssh.exe" })).toBe("'C:\\it'\\''s\\ssh.exe' -o BatchMode=yes");
    expect(sshOf({ GIT_SSH: "other" }, [["core.sshcommand", "ssh -i ~/.ssh/work"]])).toBe("ssh -i ~/.ssh/work -o BatchMode=yes");
    expect(sshOf({ GIT_SSH_COMMAND: "ssh -p 2222" }, [["core.sshcommand", "ssh -i ~/.ssh/work"]])).toBe("ssh -p 2222 -o BatchMode=yes");
  });

  it("speaks PuTTY's options to PuTTY", () => {
    expect(sshOf({ GIT_SSH: "C:\\Program Files\\PuTTY\\plink.exe" })).toBe("'C:\\Program Files\\PuTTY\\plink.exe' -batch");
    expect(sshOf({ GIT_SSH_COMMAND: '"C:/T/TortoisePlink.exe"' })).toBe('"C:/T/TortoisePlink.exe"');
    expect(sshOf({ GIT_SSH_COMMAND: "wrapper" }, [["ssh.variant", "simple"]])).toBe("wrapper");
  });
});
