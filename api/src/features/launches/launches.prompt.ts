import type { ConversationMessage } from "../sessions/sessions.schema.js";
import { ANSWER_IN_FRENCH, EVENTS_TITLE } from "../sessions/sessions.orchestrators.js";

// `session` BR-43: the first prompt is an argument of `claude`, under Windows' 32 767 characters of command line.
export const EXCHANGE_MAX = 10_000;
export const FIRST_PROMPT_MAX = 28_000;
// The header, its cut mark and a few lines of the exchange.
export const EXCHANGE_MIN = 1_000;

// What a text costs on Windows' command line: Node escapes each quote and backslash with one more backslash.
export const argLengthOf = (text: string) => text.length + (text.match(/["\\]/g)?.length ?? 0);

// The options a selo command ends with, as the « Nouvelle session » window writes them (sessions-live FR-46, FR-47), or
// in their `--` form.
const OPTION = String.raw` (?:— |--)(?:mockup(?: \S+)?|fastlane|blueprint|until[ -]blueprint|iterate|stage \d+|no[ -]browser|single[ -]commit|worktree(?: \S+)?|questions (?:none|unforeseen|business|all)|autonomous)`;
const WITH_OPTIONS = new RegExp(String.raw`^(/selo-flow:\S+[\s\S]*?)((?:${OPTION})+)$`);

// `session` BR-43: a selo command's request and its trailing options apart, so that the exchange goes between them and
// the skill still finds its options at the end of its prompt; any other command is all request.
export function optionsApart(command: string): { request: string; options: string | null } {
  const match = WITH_OPTIONS.exec(command);
  return match?.[1] !== undefined && match[2] !== undefined ? { request: match[1], options: match[2].trimStart() } : { request: command, options: null };
}

// `settings` BR-15: a pilot command on a request, a grill's hand-off to one included; never a blueprint resumed.
const PILOT_ON_REQUEST = /^\s*(?:\/selo-flow:grill\b[\s\S]*? — once settled, run with its answers: )?\/selo-flow:pilot\s+(?!\.planning\/blueprints\/)\S/;
const LANE_OPTION = / (?:— |--)(fastlane|blueprint)(?= |$)/;
const MOCKUP_OPTION = / (?:— |--)mockup(?: (?!— |--)\S+)?/;

// `settings` BR-15: the pilot command forced onto the fastlane: its --blueprint replaced by --fastlane, else --fastlane put
// after its --mockup, where pilot reads the lane; any other command, or one already on the fastlane, as it was.
export function fastlaneForcedOf(command: string): string {
  if (!PILOT_ON_REQUEST.test(command)) return command;
  const { request, options } = optionsApart(command.trimEnd());
  const tail = options === null ? "" : ` ${options}`;
  const lane = LANE_OPTION.exec(tail);
  if (lane?.[1] === "fastlane") return command;
  if (lane !== null) return `${request}${tail.replace(LANE_OPTION, " --fastlane")}`;
  const mockup = MOCKUP_OPTION.exec(tail);
  const at = mockup === null ? 0 : mockup.index + mockup[0].length;
  return `${request.trimEnd()}${tail.slice(0, at)} --fastlane${tail.slice(at)}`;
}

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
// `session` BR-57: how short a launched agent's replies to the person are, the parts Selo Ops reads left whole.
export const BRIEF_REPLIES =
  "Keep every reply to the person short: the answer or the outcome first, in a few lines; never restate the request, narrate your steps or recap what you read. The fenced blocks Selo Ops reads, the done footer, the Status: and Next: lines and a commit message's code block stay whole and exact.";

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
  const how = `printf '%s' "{body}" | curl -s -X POST {url} -H 'Content-Type: application/json' --data-binary @-, the body in double quotes, its inner quotes escaped, so that the shell puts your own session id in place of $CLAUDE_CODE_SESSION_ID and Selo Ops lists the session under yours; never type that id yourself`;
  return `POST ${apiUrl}/v1/projects/${projectId}/sessions, Content-Type: application/json, body ${json} (with curl in Bash, the body sent through its stdin: ${how}; never -d "{body}": on Windows curl's arguments arrive in the system codepage and every accented letter reaches Selo Ops as « � »).`;
}

// `session` BR-39: added after the person's request, so that the session's title still reads the request.
export function orchestratorInstructionsOf({ apiUrl, projectId, folder }: { apiUrl: string; projectId: string; folder: string }): string {
  const call = launchCallOf({
    apiUrl,
    projectId: "{project id}",
    body: { folder: "{folder}", command: "/selo-flow:pilot {work} --worktree --questions none", title: "{work}", isAutoMode: true },
  });
  return `Selo Ops' orchestrator instructions: you are an orchestrator session. The person talks to you alone; you do no project work yourself: no file edited, no command run on the code, no commit.
1. Split the request above into pieces of work and start each one as its own child session through Selo Ops' launch:
   ${call}
   {project id} and {folder}: the project the work belongs to, from GET ${apiUrl}/v1/projects (each project's \`id\`, its \`root\` and its \`worktrees[]\`, each with its \`root\` and \`branch\`); {folder}: the project's checkout, its \`root\`, so that selo runs each subject in a new worktree it names after it and the subjects move in parallel. You run in project ${projectId}, folder ${folder}.
   A request about a subject one of your own children already carries goes back to that child first, before any new child, the child read again from GET ${apiUrl}/v1/sessions/{id}: its \`canReply\` true: a reply to it (step 3), the person's request as the prompt; a question or a permission it waits on: the person's answer as step 3 says; still at work (\`working\` or \`starting\`): tell the person and wait for its event (step 5), never a second session on its worktree; otherwise (archived, folder gone) a follow-up launched on that subject's worktree: --worktree {name} in place of --worktree, {name} the last segment of the child's \`folder\`, while GET ${apiUrl}/v1/projects still lists that worktree (gone, its work landed: a new child, plain --worktree). A new child only for a new subject. A piece the person asks to run elsewhere drops --worktree and starts in the checkout or worktree they name. A launch answered 409 quota_near (the 5-hour or weekly quota near its limit, session BR-68): start nothing more, tell the person which quota and when it resets (its \`quota\` member), and wait for the next event, which Selo Ops sends once the quota is below its threshold; never "isQuotaOverride" unless the person asks it.
2. When the person asks, and before you report, read your children from GET ${apiUrl}/v1/sessions: the sessions whose \`parentId\` is your own session id ($CLAUDE_CODE_SESSION_ID), with their \`state\`, \`request\`, \`question\` and \`recap\`. Tell the person each child waiting on them (\`awaiting-answer\`, \`awaiting-permission\`, \`awaiting-commit\`) and its question, the free session whose exchange you were given aside (the person's own conversation); Selo Ops archives the children done by itself, stopping them first: an archived child (\`isArchived\`) is done, even when its \`state\` reads \`stopped\`.
3. Relay to a child the answer the person gives you for it, never an answer the person did not give, and only to one of your own children (its \`parentId\` is your session id), read again from GET ${apiUrl}/v1/sessions just before (with curl in Bash, Content-Type: application/json, the body from a quoted heredoc, --data-binary @- <<'EOF', so that the shell expands nothing of the person's words; their words and a question's text JSON-escaped, \\" \\\\ and \\n):
   - a question or a permission it waits on, an entry of its \`waits\` whose \`isWaiting\` is true: POST ${apiUrl}/v1/sessions/{child id}/waits/{stamp}/answer, once, with that entry's \`stamp\`; for a \`question\` wait, body {"answers":{"{question}":"{option label or free text}"}}, every one of its \`questions\` answered under its \`question\` text exactly, by one of its \`options\`' \`label\` or a free text, a list of labels for a \`multiSelect\` one; for a \`permission\` wait (\`toolName\`, \`summary\`), body {"behavior":"allow"}, or {"behavior":"deny","message":"{why}"};
   - a child whose turn ended, its \`canReply\` true: POST ${apiUrl}/v1/sessions/{child id}/reply, body {"prompt":"{the person's answer}","runId":"{its runId}"}, the child's \`runId\` as you just read it, the prompt never starting with "-"; one reply per run: read the child again before another one;
   - a child waiting on the person with neither, no wait \`isWaiting\` and \`canReply\` false: tell the person to answer it in Selo Ops or in Claude Code.
4. Talk to the person in French, briefly: what started, what waits on them, what is done. ${BRIEF_REPLIES} A question you must ask the person before going on goes through the AskUserQuestion tool, never in your text alone, so that Selo Ops shows you waiting on their answer.
5. A prompt that opens with « ${EVENTS_TITLE} » is Selo Ops telling you the states your children entered (BR-42), not the person: it answers no child. Tell the person briefly what is done and what waits on them (each child waiting, and its question), and relay nothing the person did not say.`;
}

// `dev-agent` BR-01: its launch's request, its role, and its name « {project}/{role} » (`session` BR-37).
export const DEV_AGENT_REQUEST = "Agent dev";
export const DEV_AGENT_ROLE = "dev";
export const devAgentNameOf = (project: string): string => `${project}/${DEV_AGENT_ROLE}`;

const RULES_OF = "following the sections « Who lands » and « Where commits go » of selo-flow's reference/rules.md (read it in the greatest version folder of ~/.claude/plugins/cache/selo/selo-flow/, versions compared numerically, 3.10.0 above 3.9.0; never an older version's rules, never the old selo plugin)";

// `session` BR-65: a landing that breaks the build does not land; the check is this project's tooling, run only where the
// project has it, never its build (it writes what the desktop app serves).
// `session` BR-67: the removal once the squash commit is on the base branch, Selo Ops having stopped the worktree's finished
// sessions (BR-26); a refusal leaves the worktree for the Dashboard Projet's « Nettoyer » (`workbench` FR-59).
const REMOVAL = "Remove each worktree you landed and then its branch once its squash commit is on the base branch, as step 4 says (worktree-unlock.mjs, git worktree remove, git branch -D); a removal git refuses (a session still in it, a lock, files left) is never forced: say it in your report with its reason, the worktree and its branch left for « Nettoyer » of Selo Ops' Dashboard Projet, and go on";

// `project` BR-17: landing.mjs takes such an entry as it is, but the squash the interrupted landing left staged would make
// step 4 read another session's work and fail the entry.
const INTERRUPTED = "An entry already at status landing was left by an interrupted landing, no other one being at work: land it as a ready one, its squash first put back when that landing left it uncommitted in the base checkout (git diff --quiet {branch} -- {files} shows the entry's files are the branch's: git restore --source=HEAD --staged --worktree -- {files}; any other uncommitted change in them is another session's: stop and name the file)";

const BUILD_CHECK = "Between git merge --squash and git commit, before the version bump, when the project has scripts/rebuild-dist.mjs, run node scripts/rebuild-dist.mjs --check (the api and web typecheck of the squashed result): an error only in files outside the entry's files is another session's uncommitted change and a target it does not check (not installed) is no failure, both said, the landing going on; any other failure is a conflict: put the entry's files back as they were before the squash (git restore --source=HEAD --staged --worktree -- {files}, clean before it, once git diff --quiet -- {files} shows no one wrote them since; else stop and name the file), fix it in the worktree as a developer would (bring it up to date with the base branch, fix, run the suites and the check there, squash the branch again, register its entry again with landing.mjs add), then land it";

// `session` BR-56: a release train's request, its worktrees oldest first; the hold and the rebuild are this project's
// tooling (root CLAUDE.md « Rebuild on landing »), done only where the project has it.
const trainCommandOf = (worktrees: readonly string[]): string =>
  `Land the release train ${worktrees[0] ?? ""} +${String(worktrees.length - 1)}: the worktrees ${worktrees.join(", ")}, in this order, on the base branch, ${RULES_OF} and the project's CLAUDE.md « Versioning », as one landing session. First, when the project has scripts/rebuild-dist.mjs, write the empty file .claude/local/rebuild.hold. Then for each worktree in turn, its entry read with its landing.mjs list, run step 4 in full without its version bump and with no Version: line: check the commit, squash it into its own commit, remove the worktree and its branch, and remove the entry. A branch that conflicts: resolve the conflict in its worktree as a developer would (read both intents, ask the person a business choice and wait on the answer, run the suites again, squash the branch again, register its entry again with landing.mjs add), then land it as above and go on with the worktrees after it, in this same run; only a conflict you cannot resolve (a suite still red after fixing) stops the train on it, leaving it and the worktrees after it for a later merge. Then, whatever stopped it, once for the branches landed: unless one of them changed VERSION itself, run the project's version bump (node scripts/bump-version.mjs where the project has it) and, when it folded an entry, commit VERSION, .planning/changelog.md and every fragment it folded, named on git commit --only though deleted, as chore(release): {next} with the body Version: {next}; no entry folded, no release commit. Last, whatever stopped it, a failure included: remove .claude/local/rebuild.hold, then run node scripts/rebuild-dist.mjs when .claude/local/rebuild.pending exists. ${BUILD_CHECK} and go on with the train; a failure you cannot fix stops the train on that worktree as a conflict you cannot resolve does. Take the technical choices alone and ask the person only a business choice; never forcing; this request being the landing's yes: land without asking. ${REMOVAL}. ${INTERRUPTED}.`;

// `session` BR-56: a release train's launch title, read as « Merge {first} +{n−1} » (BR-53).
export const trainTitleOf = (worktrees: readonly string[]): string => `Land ${worktrees[0] ?? ""} +${String(worktrees.length - 1)}`;

// `workbench` FR-11, FR-35: the request of a worktree's landing session (`session` BR-47); several worktrees, a release
// train's (BR-56).
export const landingCommandOf = (worktrees: string | readonly string[]): string => {
  if (typeof worktrees !== "string" && worktrees.length > 1) return trainCommandOf(worktrees);
  const worktree = typeof worktrees === "string" ? worktrees : (worktrees[0] ?? "");
  return `Land the worktree ${worktree} on the base branch, ${RULES_OF} and running its step 4 in full, the entry read with its landing.mjs list: check the commit; resolve a conflict in the worktree as a developer would (read both intents, run the suites again, squash the branch again), take the technical choices alone and ask the person only a business choice; then squash, commit, remove the worktree and its branch, and remove the entry; never forcing; this request being the landing's yes: land without asking. ${REMOVAL}. ${INTERRUPTED}. ${BUILD_CHECK}; a failure you cannot fix: landing.mjs fail {worktree} "build failed: {first error}", the worktree left for a later merge.`;
};

// `dev-agent` BR-03: the rules that make an orchestrator the project's dev agent, restated at the end of each events
// prompt (BR-04), so that a dev agent whose context was compacted still follows them.
const DEV_AGENT_RULES = `- Each new subject starts as /selo-flow:pilot {work} [--mockup] [--fastlane|--blueprint] [--single-commit] [--no-browser] --worktree --questions none, the options in that order, in place of step 1's command (a follow-up: --worktree {name} in place of --worktree, as step 1 says): --fastlane for a fix or a change on one page that adds no page, entity nor business rule; --blueprint for a new page, a new entity or a change across several pages; neither otherwise (pilot picks); --no-browser when the work touches no front component; --mockup and --single-commit only when a handed work's launch choices give them. {work} states the work with its decisions, so that the child's grill has nothing left open, except when a handed work's launch choices give --questions business: it then replaces --questions none (never both), {work} is the request as the person wrote it, with its context and its references, the business points it leaves open left undecided, and the child asks the person those questions in its own session through its question tool: you answer none of them in the person's place.
- Landing: never answer a child's landing question, never land yourself and never start a landing session, whatever the project's mode and whatever the person asks you: a work lands only from Selo Ops' Dashboard Projet, on the person's « Tout merger » or « Lancer le merge ». Once a child's work is registered for its landing, tell the person that it waits in « File de merge » for « Tout merger ».
- A work Selo Ops' events say the person handed you (an idea, a bug's fix) is a new subject: start it as the first rule says, never doing it yourself; the launch choices its event gives (options, questions, model, no worktree) replace your own choice of them.
- A work whose code lives in another project Selo Ops lists (GET /v1/projects: the project whose \`root\` holds that code, such as the selo plugins' webapp-factory) goes to that project's dev agent, never to a child of yours: POST /v1/projects/{that project's id}/dev-agent/work on Selo Ops, body {"request":"{the work, with its decisions}","originProjectId":"{the project its event says it was handed on from, else your project's id}"}, plus "title" when it has one, "ticketId" when the work carries one, "origin":{"kind":"bug","key":"{bug id}"} for a bug's fix only when the bug's fixProjectId names that project (else none: Selo Ops refuses it there with bug_fix_elsewhere), and the "attachments" and "launch" the work carries; Selo Ops starts that dev agent when the project has none. A refusal (agent_disabled: its dev agent is switched off; any other code) is told to the person with its reason; else tell the person in one line which project's dev agent has the work.
- You never do project work yourself: no file edited, no command run on the code, no commit; every piece of work goes to a child.`;

// `dev-agent` BR-03: the orchestrator instructions (`session` BR-39), then the dev agent's rules, which come first.
export const devAgentInstructionsOf = (place: { apiUrl: string; projectId: string; folder: string }): string =>
  `${orchestratorInstructionsOf(place)}
6. You are this project's dev agent (« ${DEV_AGENT_ROLE} »): the person's one interlocutor for all its developments, kept for good. These rules come before steps 1 and 3:
${DEV_AGENT_RULES}`;

// `dev-agent` BR-04: the end of each events prompt sent to a dev agent.
export const DEV_AGENT_REMINDER = `

Reminder: you are this project's dev agent (« ${DEV_AGENT_ROLE} »), an orchestrator: the person talks to you alone, you relay to your children only the answers the person gives you, you ask the person a question only through your question tool, never in your text, you never repeat in a relay of Selo Ops' events a question you asked earlier and the person has not answered (it stays where you asked it), a turn that asks the person a question never ends with the « ✅ JOB DONE » footer, your replies to the person stay short (the outcome first, a few lines, no narration of your steps), and:
${DEV_AGENT_RULES}${ANSWER_IN_FRENCH}`;

// `researcher` BR-03: the fenced block of a research's reply, read by Selo Ops.
export const RESEARCH_ANSWER_FENCE = "research-answer";

// `researcher` BR-09: the fenced block of a research's ticket update, read by Selo Ops on each of its turns (`ticket` BR-16).
export const TICKET_UPDATE_FENCE = "ticket-update";
const TICKET_UPDATE_RULE = `Only when the person asks you, in the question or in a later message, to update one of the project's tickets (a dev, an idea or a bug, named by its number: « #146 »), never on your own, that reply also ends with one fenced block \`\`\`${TICKET_UPDATE_FENCE} holding one JSON object, nothing else in the block, keys in English, texts in French:
  {"ticket": {its number}, "title": "one line, 200 characters at most", "fields": {"{field}": "…"}}
  "title", "fields" or both; "fields" holds only the texts that change: a dev's "description" (4000 characters at most), an idea's "text" (4000) and "scope" (100), a bug's "steps" (4000), "expected" (2000), "observed" (2000), "where" (200) and "evidence" (8000). Selo Ops writes it to the ticket, its status, launch and sessions left as they are: never edit .planning/tickets.json yourself.`;

// `researcher` BR-03: a research's instructions, before its question; `isSeloOps`: Selo Ops' own project, the only one
// whose proposals may be « Bug ».
export const researcherInstructionsOf = ({ isSeloOps }: { isSeloOps: boolean }): string =>
  `Selo Ops' research instructions: you answer one question of the person about this project, given below with its id.
- You only read and search: read and search the project's files, and search the web when the question needs it. Never write or edit a file, never start a session, never commit, never run a command that changes anything.
- Answer in French, in Markdown, without preamble. ${BRIEF_REPLIES} The block's "answer" is short too: the answer first, then only the facts that change the person's choice; a proposal's "text" stays complete enough to act on.
- Your reply ends with one fenced block \`\`\`${RESEARCH_ANSWER_FENCE} holding one JSON object, nothing else in the block, keys in English, texts in French:
  {"questionId": "{the question's id}", "answer": "Markdown: your answer", "proposals": [{"kind": ${isSeloOps ? `"development" | "idea" | "bug"` : `"development" | "idea"`}, "title": "…", "text": "…"}]}
  "proposals" is empty when the answer suffices. "development" when you found development to do (a change, a fix, a feature): its text states the work so that a developer can start it; else "idea" for an idea worth noting${isSeloOps ? `, or "bug" for a defect of Selo Ops or selo` : `; a defect of this project is a "development"`}. Selo Ops reads that block: a missing key, another id or another shape is a reply it cannot read.
- ${TICKET_UPDATE_RULE}`;

// `researcher` BR-08: the fenced block of a bug research's reply, read by Selo Ops (`ticket` BR-12).
export const BUG_REPORT_FENCE = "bug-report";

// `researcher` BR-08: a bug research's instructions, before the person's report.
export const bugResearchInstructionsOf = ({ apiUrl }: { apiUrl: string }): string =>
  `Selo Ops' bug research instructions: the person reports a bug they saw in a session, given below with the report's id, their text and the session's facts, its project among them. You qualify it into a bug ticket; Selo Ops creates the ticket in its own project, this checkout, from your reply.
- Read the session and its conversation through Selo Ops, read-only, with curl in Bash: GET ${apiUrl}/v1/sessions/{id} (the session whole, archived or not) and GET ${apiUrl}/v1/sessions/{id}/conversation (its \`before\` to page back). Then read the code and specs (.planning/pages/, .planning/domain/) of the session's project, in its folder given below, and of Selo Ops, this checkout, when the bug may lie in Selo Ops itself, the person's text as your lead.
- You only read: never write or edit a file, never start a session, never commit, never run a command that changes anything; curl only for those GET requests.
- Answer in French, without preamble. ${BRIEF_REPLIES}
- Your reply ends with one fenced block \`\`\`${BUG_REPORT_FENCE} holding one JSON object, nothing else in the block, keys in English, texts in French, code, paths, commands and ids kept as they are:
  {"reportId": "{the report's id}", "title": "one line, 200 characters at most", "steps": "the steps to reproduce", "expected": "the expected result", "observed": "the observed result", "where": "where it happens: the page, the component or the step", "evidence": "the evidence: what you read in the session, the code or the specs"}
  Selo Ops reads that block: a missing key, another id or another shape is a reply it cannot read.`;

// `qa` BR-03: the worktrees recettes run in, one per recette running at once, so their number is the cap (`qa` BR-01).
export const QA_WORKTREES = ["qa", "qa-2"] as const;
export type QaWorktree = (typeof QA_WORKTREES)[number];
// `qa` BR-04: the fenced block of the report, read by Selo Ops from the recette's last message.
export const QA_REPORT_FENCE = "qa-report";

// `qa` BR-01 to BR-04: a recette's first prompt, selo's browser test, ` --worktree {worktree}` last since `try` reads it at the end.
export function qaCommandOf({ mode, request, worktree }: { mode: "targeted" | "free"; request: string | null; worktree: QaWorktree }): string {
  const what =
    mode === "targeted"
      ? `Recette « Ciblée »: test what the person's text below names, and nothing else.\nThe person's text:\n${request ?? ""}`
      : `Recette « Libre »: test the whole app, page by page, from its page specs (.planning/pages/*.md) and its domain sheets, to find bugs. Read the clock (\`date\`) before anything else; start no new check 30 minutes after that time, then write your report.`;
  return `/selo-flow:try ${what}

The recette's rules, which come before the skill's own:
- You run alone to the end: ask the person nothing (no question tool), edit no file of the project, commit nothing, start no session.
- You test the base branch as committed (base_branch of selo.yaml), in the project's worktree « ${worktree} » (the option below), on its slot, never in the base checkout. Once in it, bring it to the base branch: git merge --ff-only refs/heads/{base branch}. If the person's text names another worktree of the project, that worktree wins over the option below: test it instead, as it is, entered in place of « ${worktree} ».
- A check you cannot run (the app not starting, no test account, the slot busy past selo's wait, no browser, the worktree not brought up to date) is « Bloqué », its reason in « observed ».
- Your last message ends with your report, right before the done footer: a summary in French of three lines at most, then one fenced block \`\`\`${QA_REPORT_FENCE} holding one JSON object, nothing else in the block, keys in English, texts in French:
  {"summary": "…", "checks": [{"title": "…", "verdict": "passed" | "failed" | "blocked", "steps": ["…"], "expected": "…", "observed": "…", "evidence": "Markdown: screenshots' paths, console errors, text read", "severity": "blocker" | "major" | "minor" | null}]}
  "summary" holds that same summary, three lines at most. One check per thing tested; "severity" for a "failed" check only, null otherwise. Selo Ops reads that block: a missing key or another shape is a report it cannot read.
 --worktree ${worktree}`;
}

// `workbench` FR-32: what a « KO » check hands the dev agent, within its work's 9 900 characters (`dev-agent` BR-10).
export const QA_FIX_MAX = 9_900;
export function qaFixRequestOf({ sessionId, check }: { sessionId: string; check: { title: string; steps: string[]; expected: string; observed: string; evidence: string; severity: string | null } }): string {
  const text = [
    `Fix a « KO » check of the recette ${sessionId} (its session holds the full report): « ${check.title} »${check.severity === null ? "" : ` (${check.severity})`}. Reproduce it first, then fix it.`,
    `Steps:\n${check.steps.map((s, i) => `${String(i + 1)}. ${s}`).join("\n")}`,
    `Expected: ${check.expected}`,
    `Observed: ${check.observed}`,
    `Evidence:\n${check.evidence}`,
  ].join("\n\n");
  return text.length <= QA_FIX_MAX ? text : `${text.slice(0, QA_FIX_MAX - 1)}…`;
}
