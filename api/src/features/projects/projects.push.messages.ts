import { stripVTControlCharacters } from "node:util";

// `project` BR-82: what git said of a push, or of the remote asked, read in the C locale; pure.

// A remote helper's name may come first (`helper::https://…`).
const URL_PARTS = /^((?:[a-z0-9+.-]+::)?[a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)/i;

// A remote's address as it is shown, compared and logged: the user info of an http(s) one, any password and any query removed.
export function shownAddressOf(address: string): string {
  const parts = URL_PARTS.exec(address);
  if (parts === null) return address;
  const [, scheme = "", authority = "", path = ""] = parts;
  const at = authority.lastIndexOf("@");
  const user = /(?:^|::)https?$/i.test(scheme) ? "" : authority.slice(0, Math.max(at, 0)).replace(/:.*$/, "");
  return `${scheme}://${user === "" ? "" : `${user}@`}${authority.slice(at + 1)}${path}`;
}

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

// A user name is a token when it is this long, whether a password follows it or not.
const TOKEN_LENGTH = 16;

// The secrets of `address`, wherever a remote or a hook repeats them, and every address of the text shown as above.
export function withoutCredentials(text: string, address: string | null): string {
  const authority = URL_PARTS.exec(address ?? "")?.[2] ?? "";
  const info = authority.slice(0, Math.max(authority.lastIndexOf("@"), 0));
  const colon = info.indexOf(":");
  const user = colon === -1 ? info : info.slice(0, colon);
  const secrets = [user.length >= TOKEN_LENGTH ? user : "", colon === -1 ? "" : info.slice(colon + 1)];
  const cleaned = text.replace(/[a-z][a-z0-9+.-]*:\/\/[^\s'"<>]+/gi, shownAddressOf);
  return secrets.flatMap((s) => [s, decoded(s)]).filter((s) => s !== "").reduce((t, s) => t.replaceAll(s, "***"), cleaned);
}

export type PushRefusalCode = "remote_ahead" | "credentials_refused" | "remote_unreachable" | "branch_protected" | "push_rejected" | "push_unconfirmed" | "hook_refused" | "git_failed";

const CREDENTIALS =
  /authentication failed|could not read (?:username|password)|terminal prompts disabled|unable to get password|user interactivity has been disabled|invalid (?:username or (?:password|token)|credentials)|permission denied \(|permission to \S+ denied|access denied|not allowed to push code to this project|returned error: 40[13]|TF401027/i;
const UNREACHABLE =
  /could not resolve|failed to connect|couldn't connect|connection (?:refused|timed out|reset|closed)|operation timed out|network is unreachable|no route to host|returned error: (?:404|407|429|5\d\d)|repository .*not found|does not appear to be a git repository|does not exist|TF401019|host key verification failed|ssl|certificate|could not read from remote repository|remote end hung up|early eof|unable to access/i;
const PROTECTED = /GH006|GH013|protected branch|TF402455|only be modified through pull requests/i;
// GitHub's push protection refuses the commits, whatever the branch, under the rules' own code.
const SECRETS = /cannot contain secrets/i;
const AHEAD = /\((?:fetch first|non-fast-forward|needs force|stale info|incorrect old value provided|failed to lock|cannot lock ref)/i;
// The link broke once git had reached the remote: what went is unknown.
const CUT = /remote end hung up unexpectedly|unexpected disconnect|early eof|rpc failed|connection (?:was )?(?:reset|aborted|closed)|closed by remote host|broken pipe/i;
// git's own words when it broke before the remote answered a first time, or never reached it: nothing went.
const NOTHING_SENT = /^(?:fatal: (?:could not read from remote repository|unable to access|unable to connect|the remote end hung up upon initial contact)|error: rpc failed; curl [67] )/im;
// Said by git of its own push alone, so never a pre-push hook's refusal.
const SEND_CUT = /^(?:error: RPC failed|send-pack: unexpected disconnect)/;
const PUSH_FAILED = /^error: failed to push some refs to /;

const OUTPUT_LINES = 12;
const LINE_LENGTH = 500;
const linesOf = (text: string) => stripVTControlCharacters(text).split(/[\r\n]+/).map((l) => l.trimEnd()).filter((l) => l.trim() !== "");
// git's advice speaks of commands to type, and its progress says nothing.
const isNoise = (line: string) => /^hint:/.test(line) || /:\s+\d+% \(\d+\/\d+\)/.test(line);

// The refusal a failed run means and the last lines worth showing; an unknown message is `git_failed`. `stdout`: a push's
// `--porcelain`, one line per ref, a refused one starting with `!`. `address`: the remote's, its secrets left out.
// `isPush`: false when the remote was only asked, a cut then sending nothing.
export function pushRefusalOf({ stdout, stderr, address, isPush }: { stdout: string; stderr: string; address: string | null; isPush: boolean }): { code: PushRefusalCode; output: string[] } {
  const lines = linesOf(stderr);
  const refused = linesOf(stdout).find((l) => l.startsWith("!\t"));
  const shown = (kept: string[]) => kept.filter((l) => !isNoise(l)).slice(-OUTPUT_LINES).map((l) => withoutCredentials(l, address).slice(0, LINE_LENGTH));
  if (refused !== undefined) {
    const summary = refused.split("\t")[2] ?? "";
    // The commits went and no answer came back, often a connection cut: git's own lines say which.
    if (summary.startsWith("[remote failure]")) {
      const said = lines.filter((l) => !PUSH_FAILED.test(l) && !isNoise(l));
      return { code: "push_unconfirmed", output: shown(said.length > 0 ? said : [summary]) };
    }
    const remote = lines.flatMap((l) => (l.startsWith("remote:") && l.slice(7).trim() !== "" ? [l.slice(7).trim()] : []));
    const said = [summary, ...remote].join("\n");
    const code = AHEAD.test(summary) ? "remote_ahead" : PROTECTED.test(said) && !SECRETS.test(said) ? "branch_protected" : "push_rejected";
    return { code, output: shown(remote.length > 0 ? remote : [summary]) };
  }
  // No ref reported and git's last word: the pre-push hook refused before anything went, whatever its own output says.
  const isSendCut = isPush && lines.some((l) => SEND_CUT.test(l));
  if (!isSendCut && PUSH_FAILED.test(lines.filter((l) => !isNoise(l)).at(-1) ?? "")) return { code: "hook_refused", output: shown(lines.filter((l) => !PUSH_FAILED.test(l))) };
  const said = lines.join("\n");
  if (isPush && CUT.test(said) && !NOTHING_SENT.test(said) && !CREDENTIALS.test(said)) return { code: "push_unconfirmed", output: shown(lines.filter((l) => !PUSH_FAILED.test(l))) };
  return { code: CREDENTIALS.test(said) ? "credentials_refused" : UNREACHABLE.test(said) ? "remote_unreachable" : "git_failed", output: shown(lines) };
}
