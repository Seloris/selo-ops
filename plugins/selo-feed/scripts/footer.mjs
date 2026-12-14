// The shapes selo-flow's rules-ops.md writes at the end of a turn — the done footer, a commit message proposed in the
// code block that ends the message, `Status:` lines — read once, here: the ops export (ops.mjs) and Selo Ops' web
// (markdownShapes.ts, which mirrors this module and its cases, tests/fixtures/footer-cases.mjs). No import, so the web
// can take it as it is.

export const DONE_HEADING = /^##\s*(?:✅\s*)?JOB DONE\s*$/;
// The lines a footer may hold after its heading; anything else and there is no footer. A `{Word}: …` line this module
// does not know is accepted and ignored, so a newer writer's line never voids the footer; `Changelog:` and `Next:` keep
// their own alternatives, a space after the colon optional as before.
export const FOOTER_LINE = /^(?:>|`[0-9a-f]{7,40}`|Changelog:|Next:|[A-Z][A-Za-z-]*:(?:\s|$)|$)/;
export const COMMIT_LINE = /^`([0-9a-f]{7,40})`\s+(.*)$/;
export const CHANGELOG_LINE = /^Changelog:\s*(.+)$/;
// Review: {kind} — {reason}, the triage of the work (selo-flow's rules.md); an unknown kind is an unknown line, ignored.
export const REVIEW_LINE = /^Review:\s*(none|functional|code|functional\+code|plan)(?:\s+[—–-]\s*(.*?))?\s*$/;
// Next: {summary} · `{prompt}`, the prompt optional.
export const NEXT_LINE = /^Next:\s*(.*?)(?:\s*·\s*`([^`]+)`)?\s*$/;
// The scope is optional (`chore: …`); the type from the known list, so a yaml or code block is no commit.
export const COMMIT_SUBJECT = /^(?:feat|fix|refactor|perf|test|docs|style|tools|ops|chore)(?:\([^)]+\))?!?: \S/;
export const FENCE = /^\s*(?:```|~~~)/;
export const STATUS_LINE = /^Status:\s+(\S.*)$/;

// For each line, whether it is a fence or inside a fenced block.
export const fenced = (lines) => {
  let inside = false;
  return lines.map((l) => (FENCE.test(l) ? ((inside = !inside), true) : inside));
};

// The message's shapes: `done` (the footer ending it: its heading outside a code block, only footer lines after it;
// `review` its first `Review:` line of a known kind, else null),
// `commit` (the message of the code block ending it, none under a footer), `status` (its last `Status:` line outside
// code blocks), and `body`: the lines before the footer or the commit block, trimmed, those inside code blocks left out.
export function shapes(message) {
  let lines = String(message ?? "").replace(/\r\n/g, "\n").split("\n");
  const inBlock = fenced(lines);
  const status = lines.map((l, i) => (inBlock[i] ? null : STATUS_LINE.exec(l.trim()))).filter(Boolean).at(-1)?.[1].trim() ?? null;
  let done = null;
  const heading = lines.findLastIndex((l, i) => !inBlock[i] && DONE_HEADING.test(l.trim()));
  if (heading >= 0 && lines.slice(heading + 1).every((l) => FOOTER_LINE.test(l.trim()))) {
    const tail = lines.slice(heading + 1).map((l) => l.trim()).filter(Boolean);
    done = {
      recap: tail.find((l) => l.startsWith(">"))?.replace(/^>\s*/, "") ?? null,
      commits: tail.map((l) => COMMIT_LINE.exec(l)).filter(Boolean).map((c) => ({ sha: c[1], subject: c[2].split(" · ")[0].trim() })),
      changelog: tail.map((l) => CHANGELOG_LINE.exec(l)).find(Boolean)?.[1].trim() ?? null,
      next: tail.map((l) => NEXT_LINE.exec(l)).filter(Boolean).map((n) => ({ summary: n[1].trim(), prompt: n[2] ?? null })),
      review: tail.map((l) => REVIEW_LINE.exec(l)).filter(Boolean).map((r) => ({ kind: r[1], reason: r[2]?.trim() || null }))[0] ?? null,
    };
    lines = lines.slice(0, heading);
  }
  let commit = null;
  let end = lines.length - 1;
  while (end >= 0 && !lines[end].trim()) end -= 1;
  if (!done && end >= 1 && /^\s*(?:```|~~~)\s*$/.test(lines[end])) {
    const start = lines.slice(0, end).findLastIndex((l) => FENCE.test(l));
    const block = start >= 0 ? lines.slice(start + 1, end) : [];
    const first = block.findIndex((l) => l.trim());
    if (first >= 0 && COMMIT_SUBJECT.test(block[first].trim())) {
      commit = { subject: block[first].trim(), body: block.slice(first + 1).join("\n").trim() };
      lines = lines.slice(0, start);
    }
  }
  const outside = fenced(lines);
  const body = lines.filter((l, i) => !outside[i]).map((l) => l.trim()).filter((l) => l && l !== "---");
  return { done, commit, status, body };
}
