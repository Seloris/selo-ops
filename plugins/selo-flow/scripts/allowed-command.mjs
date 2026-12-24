// What quiet.mjs runs: a session's allowlist lets it through with any command, so it checks the command itself.
// Accepted, alone or chained (`&&`, `||`, `;`, `|`, `( … )`), each part on its own: a `build`, `test`, `lint`, `prepare` or
// `handoff` command of the manifest's components with anything after it (a file, a filter, options), `node --test …`, git
// that only reads, `cd {path}`. Never their `integration_tests` (the person asks for it by name), `land`, `serve` nor `demo`.
// Everything else is refused, and so is what would hide a command from this reading: a substitution, a variable, a
// redirection but `2>&1`, a comment. It is a guard against a slip, not a sandbox: a test may run anything.
import { COMMAND_KEYS, readManifest } from "./manifest.mjs";

const PUSH = /\bgit\b(\s+-\S+(\s+[^-\s]\S*)?)*\s+push\b/;
const GIT_READS = ["blame", "cat-file", "describe", "diff", "for-each-ref", "grep", "log", "ls-files", "ls-tree", "merge-base", "rev-list", "rev-parse", "shortlog", "show", "show-ref", "status"];
// Reading only with these words after the subcommand.
const GIT_LISTS = { branch: ["--list", "--show-current"], stash: ["list"], worktree: ["list"] };
// An option of a reading git that writes a file or starts a program, in every abbreviation git takes.
const GIT_ESCAPES = /^--(o$|o=|ou|op|ext|textc)/;
const ASSIGNMENT = /^[A-Za-z_]\w*=/;
const PLACEHOLDER = /^\{\w+\}$/;
const RUN_KEYS = ["build", "test", "lint", "prepare", "handoff"];

// The commands of a shell line, each a list of words, quotes resolved. Throws on what only the shell could resolve.
// `isPosix`: sh or Git Bash; else cmd.exe, where a single quote and a backslash are plain characters.
export function parts(line, isPosix) {
  const found = [[]];
  let word = null;
  const endWord = () => {
    if (word !== null) found.at(-1).push(word);
    word = null;
  };
  const refuse = (what) => {
    throw new Error(`${what} is not read here`);
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "'" && isPosix) {
      const end = line.indexOf("'", i + 1);
      if (end < 0) refuse("an open quote");
      word = (word ?? "") + line.slice(i + 1, end);
      i = end;
    } else if (c === '"') {
      word ??= "";
      for (i++; line[i] !== '"'; i++) {
        if (i >= line.length) refuse("an open quote");
        if (isPosix ? /[$`]/.test(line[i]) : line[i] === "%") refuse("a variable or a substitution");
        if (isPosix && line[i] === "\\" && /[$`"\\\n]/.test(line[i + 1] ?? "")) i++;
        word += line[i];
      }
    } else if (c === "\\" && isPosix) {
      i++;
      if (line[i] !== "\n") word = (word ?? "") + (line[i] ?? "");
    } else if (/[ \t]/.test(c)) endWord();
    else if (word === null && /^2>&1(?![^\s;&|)])/.test(line.slice(i))) i += 3;
    else if (/[;&|()\r\n]/.test(c)) {
      endWord();
      found.push([]);
    } else if (isPosix ? /[$`]/.test(c) : /[%^]/.test(c)) refuse("a variable or a substitution");
    else if (/[<>]/.test(c)) refuse("a redirection");
    else if (c === "#" && word === null && isPosix) refuse("a comment");
    else word = (word ?? "") + c;
  }
  endWord();
  return found.filter((words) => words.length);
}

const withoutAssignments = (words) => words.slice(words.findIndex((w) => !ASSIGNMENT.test(w)));

function isReadingGit(words) {
  let rest = words.slice(1);
  while (rest[0] === "-C" || rest[0] === "--no-pager") rest = rest.slice(rest[0] === "-C" ? 2 : 1);
  const [name, ...args] = rest;
  if (args.some((a) => GIT_ESCAPES.test(a)) || (name === "grep" && args.some((a) => /^-[^-]*O/.test(a)))) return false; // -O: grep's pager
  if (Object.hasOwn(GIT_LISTS, name)) return GIT_LISTS[name].includes(args[0]);
  return GIT_READS.includes(name);
}

// `words` starts as `command` does, up to its placeholder (`{files}`), and holds every word that follows it.
function isManifestCommand(words, command) {
  const at = command.findIndex((w) => PLACEHOLDER.test(w));
  const start = at < 0 ? command : command.slice(0, at);
  const after = at < 0 ? [] : command.slice(at + 1).filter((w) => !PLACEHOLDER.test(w));
  return start.length > 0 && start.every((w, i) => words[i] === w) && after.every((w) => words.includes(w, start.length));
}

// Each command of the manifest: its key and its words, the variables set before it included.
function manifestCommands(dir, isPosix) {
  const { components } = readManifest(dir);
  return components.flatMap((c) =>
    COMMAND_KEYS.flatMap((key) => {
      try {
        return c.commands[key] ? parts(String(c.commands[key]), isPosix).map((words) => ({ key, words })) : [];
      } catch {
        return []; // written with what is not read here: run it without quiet.mjs
      }
    }),
  );
}

// The key of a command never run here that `segment` is, though it may start as one of `RUN_KEYS` (`matched`, their words):
// it holds all of its words, in any order, and more of them than `matched`; for the integration tests, one word that sets
// them apart (a variable, a file, a folder or what lies in it) is enough. null when it is none.
function forbiddenKey(segment, known, matched) {
  const own = new Set(matched.flat());
  const isSame = (word, theirs) => word === theirs || word.startsWith(`${theirs}/`);
  const isIt = ({ key, words }) => {
    const theirs = words.filter((w) => !PLACEHOLDER.test(w));
    if (theirs[0] === "cd") return false;
    if (theirs.length > Math.max(0, ...matched.map((m) => m.length)) && theirs.every((w) => segment.includes(w))) return true;
    if (key !== "integration_tests" || !matched.length || withoutAssignments(theirs)[0] !== withoutAssignments(segment)[0]) return false;
    return theirs.some((w) => !own.has(w) && (!w.startsWith("-") || w.includes("=")) && segment.some((word) => isSame(word, w)));
  };
  return known.find((c) => !RUN_KEYS.includes(c.key) && isIt(c))?.key ?? null;
}

// Why quiet.mjs does not run `line` from `dir`; null when it does.
export function refusal(line, { dir = process.cwd(), isPosix = true } = {}) {
  if (PUSH.test(line)) return "quiet.mjs never runs git push";
  let segments;
  try {
    segments = parts(line, isPosix);
  } catch (e) {
    return `${e.message}: give the command alone (its output is already filtered)`;
  }
  if (!segments.length) return "no command";
  let known = null;
  let noManifest = "";
  for (const segment of segments) {
    if (segment[0] === "git" ? isReadingGit(segment) : segment[0] === "cd" && segment.length === 2) continue;
    // A variable set before git may name a program it starts: none is taken there.
    const words = withoutAssignments(segment);
    const isNodeTest = words[0] === "node" && words[1] === "--test" && !words.some((w) => /^(-[a-z]*[ep]|--(eval|print))/.test(w));
    try {
      known ??= manifestCommands(dir, isPosix);
    } catch (e) {
      known = [];
      noManifest = ` (${e.message})`;
    }
    const matched = known.filter((c) => RUN_KEYS.includes(c.key) && isManifestCommand(words, withoutAssignments(c.words))).map((c) => c.words);
    if (isNodeTest) matched.push(["node", "--test"]);
    const forbidden = forbiddenKey(segment, known, matched);
    if (forbidden) return `« ${segment.join(" ")} » is the manifest's \`${forbidden}\`, which quiet.mjs never runs`;
    if (matched.length) continue;
    return `« ${segment.join(" ")} » is none of what quiet.mjs runs: a build, test, lint, prepare or handoff command of the manifest with anything after it, node --test, a git that only reads, each alone or after \`cd {path} &&\`${noManifest}. Run it without quiet.mjs`;
  }
  return null;
}
