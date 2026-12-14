// sessions-live FR-85: selo's shapes in a message of Claude, taken out before the rest renders as Markdown — the done
// footer that ends it, a commit message proposed in the code block that ends it (none under a footer), and its `Status:` lines.

export interface DoneCommit {
  hash: string;
  subject: string;
  // What follows the subject: « branch `main` · not pushed ».
  where: string;
}

export type DoneShape = {
  kind: "done";
  recap: string | null;
  commits: DoneCommit[];
  changelog: string | null;
  next: { summary: string; prompt: string | null }[];
  // `session` BR-87: the first `Review:` line of a known kind, else null.
  review: { kind: ReviewKind; reason: string | null } | null;
};

export type ReviewKind = "none" | "functional" | "code" | "functional+code" | "plan";

export type Shape = { kind: "markdown"; text: string } | { kind: "status"; text: string } | { kind: "commit"; message: string } | DoneShape;

const DONE_HEADING = /^##\s*(✅\s*)?JOB DONE\s*$/;
// selo-feed's own: an unknown `{Word}: …` line is accepted and ignored, so a newer writer's line never voids the footer;
// `Changelog:` and `Next:` keep their own alternatives, a space after the colon optional as before.
const FOOTER_LINE = /^(?:>|`[0-9a-f]{7,40}`|Changelog:|Next:|[A-Z][A-Za-z-]*:(?:\s|$)|$)/;
const COMMIT_SUBJECT = /^(feat|fix|refactor|perf|test|docs|style|tools|ops|chore)(\([^)]+\))?!?: \S/;
const FENCE = /^\s*(```|~~~)/;
const STATUS = /^Status:\s+(\S.*)$/;
// selo-feed's REVIEW_LINE: an unknown kind is an unknown line, ignored.
const REVIEW = /^Review:\s*(none|functional|code|functional\+code|plan)(?:\s+[—–-]\s*(.*?))?\s*$/;

function doneOf(lines: string[]): DoneShape {
  const done: DoneShape = { kind: "done", recap: null, commits: [], changelog: null, next: [], review: null };
  for (const raw of lines) {
    const line = raw.trim();
    const commit = /^`([0-9a-f]{7,40})`\s+(.*)$/.exec(line);
    const next = /^Next:\s*(.*)$/.exec(line);
    const review = REVIEW.exec(line);
    if (line.startsWith(">")) done.recap = line.replace(/^>\s*/, "");
    else if (commit) {
      const [subject = "", ...where] = (commit[2] ?? "").split(" · ");
      done.commits.push({ hash: commit[1] ?? "", subject, where: where.join(" · ") });
    } else if (review) done.review ??= { kind: review[1] as ReviewKind, reason: review[2]?.trim() || null };
    else if (line.startsWith("Changelog:")) done.changelog = line.replace(/^Changelog:\s*/, "");
    else if (next) {
      const parts = /^(.*?)\s*·\s*`([^`]+)`\s*$/.exec(next[1] ?? "");
      done.next.push(parts ? { summary: parts[1] ?? "", prompt: parts[2] ?? null } : { summary: next[1] ?? "", prompt: null });
    }
  }
  return done;
}

// The commit message of the fenced block that ends `lines`, with the lines before it; null when the block is no commit.
function commitAtEnd(lines: string[]): { before: string[]; message: string } | null {
  let end = lines.length - 1;
  while (end >= 0 && lines[end]?.trim() === "") end -= 1;
  if (end < 1 || !/^\s*(```|~~~)\s*$/.test(lines[end] ?? "")) return null;
  let start = end - 1;
  while (start >= 0 && !FENCE.test(lines[start] ?? "")) start -= 1;
  if (start < 0) return null;
  const body = lines.slice(start + 1, end);
  const first = body.find((l) => l.trim() !== "");
  if (first === undefined || !COMMIT_SUBJECT.test(first.trim())) return null;
  return { before: lines.slice(0, start), message: body.join("\n").trim() };
}

export function splitShapes(text: string): Shape[] {
  let lines = text.replace(/\r\n/g, "\n").split("\n");
  let done: Shape | null = null;
  // The footer ends the message: its heading outside a code block, only footer lines after it.
  let heading = -1;
  let isInBlock = false;
  lines.forEach((l, i) => {
    if (FENCE.test(l)) isInBlock = !isInBlock;
    else if (!isInBlock && DONE_HEADING.test(l.trim())) heading = i;
  });
  if (heading >= 0 && lines.slice(heading + 1).every((l) => FOOTER_LINE.test(l.trim()))) {
    let rule = heading - 1;
    while (rule >= 0 && lines[rule]?.trim() === "") rule -= 1;
    const start = rule >= 0 && lines[rule]?.trim() === "---" ? rule : heading;
    done = doneOf(lines.slice(heading + 1));
    lines = lines.slice(0, start);
  }
  let commit: Shape | null = null;
  // A message ending with a done footer committed already: its closing code block waits on nothing.
  const proposed = done ? null : commitAtEnd(lines);
  if (proposed) {
    commit = { kind: "commit", message: proposed.message };
    lines = proposed.before;
  }
  const shapes: Shape[] = [];
  let chunk: string[] = [];
  const flush = () => {
    const markdown = chunk.join("\n").trim();
    if (markdown) shapes.push({ kind: "markdown", text: markdown });
    chunk = [];
  };
  let isInFence = false;
  for (const line of lines) {
    if (FENCE.test(line)) isInFence = !isInFence;
    const status = isInFence ? null : STATUS.exec(line.trim());
    if (status) {
      flush();
      shapes.push({ kind: "status", text: status[1] ?? "" });
    } else chunk.push(line);
  }
  flush();
  return [...shapes, ...(commit ? [commit] : []), ...(done ? [done] : [])];
}

// sessions-live FR-85: a link opens only a web or mail address; any other (`javascript:`, a file, a relative path) is text.
export const safeHref = (url: string): string | null => (/^(https?:|mailto:)/i.test(url.trim()) ? url.trim() : null);

// sessions-live FR-146, `desktop` BR-05: a claude.ai artifact's address, of chat, of code or published; https and claude.ai alone.
export const isArtifactHref = (url: string): boolean => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.host === "claude.ai" && parsed.username === "" && parsed.password === "" && /^\/(?:(?:code\/)?artifact|public\/artifacts)\/[\w-]+\/?$/.test(parsed.pathname);
  } catch {
    return false;
  }
};
