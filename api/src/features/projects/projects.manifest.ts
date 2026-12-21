// `project` BR-15: the project's base branch is the `base_branch` key of its base checkout's `selo.yaml`, read and written
// here as selo's manifest reader reads it: a top-level key, a plain or quoted scalar, a `#` after a space opening a comment,
// the last line of a key repeated winning.
export const MANIFEST_FILE = "selo.yaml";
export const DEFAULT_BASE_BRANCH = "main";

// Groups: the key, its spaces, the value, a comment after it.
const KEY_LINE = /^(base_branch:)([ \t]*)("[^"\r\n]*"|'[^'\r\n]*'|(?:[^\s#][^\r\n]*?)?)([ \t]+#[^\r\n]*)?[ \t]*(?=\r?$)/gm;

const lastKeyLine = (text: string) => [...text.matchAll(KEY_LINE)].pop();

// The base branch the manifest names, `main` when it names none, as selo reads it; null without a manifest.
export function baseBranchOf(text: string): string;
export function baseBranchOf(text: string | null): string | null;
export function baseBranchOf(text: string | null): string | null {
  if (text === null) return null;
  const value = lastKeyLine(text)?.[3]?.trim() ?? "";
  const unquoted = /^(["']).*\1$/.test(value) ? value.slice(1, -1) : value;
  return unquoted === "" ? DEFAULT_BASE_BRANCH : unquoted;
}

// `project` BR-41: where a detached project's `.planning/` lies, the `planning` key read as the base branch is: `project`
// keeps it at the checkout's root, any other value or none in the selo home.
const PLANNING_LINE = /^planning:[ \t]*("[^"\r\n]*"|'[^'\r\n]*'|(?:[^\s#][^\r\n]*?)?)(?:[ \t]+#[^\r\n]*)?[ \t]*(?=\r?$)/gm;
export function isProjectPlanning(text: string): boolean {
  const value = [...text.matchAll(PLANNING_LINE)].pop()?.[1]?.trim() ?? "";
  return (/^(["']).*\1$/.test(value) ? value.slice(1, -1) : value) === "project";
}

// The manifest with only the key's value replaced, every other byte kept (one space after the key when it had none); a
// manifest without the key gets it after its `name:` line (first otherwise), in the file's line ending.
export function withBaseBranch(text: string, branch: string): string {
  const line = lastKeyLine(text);
  if (line !== undefined) {
    const [whole, key, spaces, , comment] = line;
    return `${text.slice(0, line.index)}${key}${spaces === "" ? " " : spaces}${branch}${comment ?? ""}${text.slice(line.index + whole.length)}`;
  }
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const name = /^name:[^\r\n]*(\r?\n|$)/m.exec(text);
  const at = name === null ? 0 : name.index + name[0].length;
  // A `name:` line ending the file without a line break.
  const before = name !== null && name[1] === "" ? `${text.slice(0, at)}${eol}` : text.slice(0, at);
  return `${before}base_branch: ${branch}${eol}${text.slice(at)}`;
}
