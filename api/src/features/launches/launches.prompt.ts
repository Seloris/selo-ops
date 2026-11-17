import type { ConversationMessage } from "../sessions/sessions.schema.js";
import { EVENTS_TITLE } from "../sessions/sessions.orchestrators.js";

// `session` BR-43: the first prompt is an argument of `claude`, under Windows' 32 767 characters of command line.
export const EXCHANGE_MAX = 10_000;
export const FIRST_PROMPT_MAX = 28_000;
// The header, its cut mark and a few lines of the exchange.
export const EXCHANGE_MIN = 1_000;

// What a text costs on Windows' command line: Node escapes each quote and backslash with one more backslash.
export const argLengthOf = (text: string) => text.length + (text.match(/["\\]/g)?.length ?? 0);

// The end of a text costing `budget` at most, never starting inside a surrogate pair.
function tailOf(text: string, budget: number): string {
  let start = text.length;
  let cost = 0;
  while (start > 0) {
    const weight = argLengthOf(text[start - 1] ?? "");
    if (cost + weight > budget) break;
    cost += weight;
    start -= 1;
  }
  const code = text.charCodeAt(start);
  return text.slice(code >= 0xdc00 && code <= 0xdfff ? start + 1 : start);
}

// `session` BR-43: listed under the orchestrator, yet the person's own conversation (no event, never archived).
const NOTE = "now listed as your child: the person's own conversation, not a piece of work to follow up or report on.";

// `session` BR-43: the person's and Claude's texts in order, the newest kept within `budget`; a cut names the session and
// the offset to read the older part from through Selo Ops.
export function exchangeOf({ apiUrl, sessionId, messages, before, budget }: { apiUrl: string; sessionId: string; messages: ConversationMessage[]; before: number | null; budget: number }): string {
  const turns = messages.flatMap((m) => {
    const text = m.parts.flatMap((p) => (p.kind === "text" ? [p.text] : [])).join("\n\n");
    return text === "" ? [] : [{ offset: m.offset, text: `${m.role === "person" ? "Person" : "Claude"}: ${text}` }];
  });
  // `before`: the messages older than the oldest kept; `from`: the newest message, whose start is cut, and on.
  const header = (offset: number | null, query: "before" | "from" = "before") =>
    offset === null
      ? `The exchange of the free session ${sessionId}, ${NOTE} The person's and Claude's texts, oldest first:`
      : `The exchange of the free session ${sessionId}, ${NOTE} The person's and Claude's texts, oldest first; it is cut: read the rest through GET ${apiUrl}/v1/sessions/${sessionId}/conversation?${query}=${String(offset)} (and its \`before\` to page back) if you need it:`;
  // The newest turns that fit whole, with the header naming the oldest kept.
  let kept = 0;
  let cost = 0;
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const turn = turns[i];
    if (turn === undefined) break;
    const isCut = i > 0 || before !== null;
    if (argLengthOf(header(isCut ? turn.offset : null)) + 2 + cost + argLengthOf(turn.text) + 2 > budget) break;
    cost += argLengthOf(turn.text) + 2;
    kept += 1;
  }
  const shown = turns.slice(turns.length - kept);
  const oldest = shown[0];
  if (oldest !== undefined) {
    const isCut = kept < turns.length || before !== null;
    return [header(isCut ? oldest.offset : null), ...shown.map((t) => t.text)].join("\n\n");
  }
  // Not even the newest turn fits whole: its end, marked « … ».
  const newest = turns.at(-1);
  if (newest === undefined) return header(before);
  const head = header(newest.offset, "from");
  return `${head}\n\n…${tailOf(newest.text, Math.max(0, budget - argLengthOf(head) - 3))}`;
}

// `session` BR-38: how a session starts a child through Selo Ops' launch, naming itself as the parent, as the
// orchestrator's instructions give it (BR-39).
export function launchCallOf({ apiUrl, projectId, body }: { apiUrl: string; projectId: string; body: Record<string, unknown> }): string {
  const json = JSON.stringify({ ...body, parentSessionId: "$CLAUDE_CODE_SESSION_ID" });
  return `POST ${apiUrl}/v1/projects/${projectId}/sessions, Content-Type: application/json, body ${json} (with curl in Bash, the body sent through its stdin: printf '%s' "{body}" | curl -s -X POST {url} -H 'Content-Type: application/json' --data-binary @-, the body in double quotes, its inner quotes escaped, so that the shell puts your own session id in place of $CLAUDE_CODE_SESSION_ID and Selo Ops lists the session under yours; never type that id yourself; never -d "{body}": on Windows curl's arguments arrive in the system codepage and every accented letter reaches Selo Ops as « � »)`;
}

// `session` BR-39: added after the person's request, so that the session's title still reads the request.
export function orchestratorInstructionsOf({ apiUrl, projectId, folder }: { apiUrl: string; projectId: string; folder: string }): string {
  const call = launchCallOf({
    apiUrl,
    projectId: "{project id}",
    body: { folder: "{folder}", command: "/selo-flow:pilot {work} --worktree --autonomous", title: "{work}", isAutoMode: true },
  });
  return `Selo Ops' orchestrator instructions: you are an orchestrator session. The person talks to you alone; you do no project work yourself: no file edited, no command run on the code, no commit.
1. Split the request above into pieces of work and start each one as its own child session through Selo Ops' launch:
   ${call}.
   {project id} and {folder}: the project the work belongs to, from GET ${apiUrl}/v1/projects (each project's \`id\`, its \`root\` and its \`worktrees[]\`, each with its \`root\` and \`branch\`); {folder}: the project's checkout, its \`root\`, so that selo runs each subject in a new worktree it names after it and the subjects move in parallel. You run in project ${projectId}, folder ${folder}.
   A request about a subject one of your own children already carries goes back to that child first, before any new child, the child read again from GET ${apiUrl}/v1/sessions (step 2): its \`canReply\` true: a reply to it (step 3), the person's request as the prompt; a question or a permission it waits on: the person's answer as step 3 says; still at work (\`working\` or \`starting\`): tell the person and wait for its event (step 5), never a second session on its worktree; otherwise (archived, closed) a follow-up launched on that subject's worktree: --worktree {name} in place of --worktree, {name} the last segment of the child's \`folder\`, while GET ${apiUrl}/v1/projects still lists that worktree (gone, its work landed: a new child, plain --worktree). A new child only for a new subject. A piece the person asks to run elsewhere drops --worktree and starts in the checkout or worktree they name.
2. When the person asks, and before you report, read your children from GET ${apiUrl}/v1/sessions: the sessions whose \`parentId\` is your own session id ($CLAUDE_CODE_SESSION_ID), with their \`state\`, \`request\`, \`question\` and \`recap\`. Tell the person each child waiting on them (\`awaiting-answer\`, \`awaiting-permission\`, \`awaiting-commit\`) and its question, the free session whose exchange you were given aside (the person's own conversation); Selo Ops archives the children done by itself, stopping them first: an archived child (\`isArchived\`) is done, even when its \`state\` reads \`stopped\`.
3. Relay to a child the answer the person gives you for it, never an answer the person did not give, and only to one of your own children (its \`parentId\` is your session id), read again from GET ${apiUrl}/v1/sessions just before (with curl in Bash, Content-Type: application/json, the body from a quoted heredoc, --data-binary @- <<'EOF', so that the shell expands nothing of the person's words; their words and a question's text JSON-escaped, \\" \\\\ and \\n):
   - a question or a permission it waits on, an entry of its \`waits\` whose \`isWaiting\` is true: POST ${apiUrl}/v1/sessions/{child id}/waits/{stamp}/answer, once, with that entry's \`stamp\`; for a \`question\` wait, body {"answers":{"{question}":"{option label or free text}"}}, every one of its \`questions\` answered under its \`question\` text exactly, by one of its \`options\`' \`label\` or a free text, a list of labels for a \`multiSelect\` one; for a \`permission\` wait (\`toolName\`, \`summary\`), body {"behavior":"allow"}, or {"behavior":"deny","message":"{why}"};
   - a child whose turn ended, its \`canReply\` true: POST ${apiUrl}/v1/sessions/{child id}/reply, body {"prompt":"{the person's answer}","runId":"{its runId}"}, the child's \`runId\` as you just read it, the prompt never starting with "-"; one reply per run: read the child again before another one;
   - a child waiting on the person with neither, no wait \`isWaiting\` and \`canReply\` false: tell the person to answer it in Selo Ops or in Claude Code.
4. Talk to the person in French, briefly: what started, what waits on them, what is done. A question you must ask the person before going on goes through the AskUserQuestion tool, never in your text alone, so that Selo Ops shows you waiting on their answer.
5. A prompt that opens with « ${EVENTS_TITLE} » is Selo Ops telling you the states your children entered (BR-42), not the person: it answers no child. Tell the person briefly what is done and what waits on them (each child waiting, and its question), and relay nothing the person did not say.`;
}
