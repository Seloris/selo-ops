import type { ConversationMessage } from "../sessions/sessions.schema.js";
import { ANSWER_IN_FRENCH, EVENTS_TITLE } from "../sessions/sessions.orchestrators.js";

// `session` BR-43: the first prompt is an argument of `claude`, under Windows' 32 767 characters of command line.
export const EXCHANGE_MAX = 10_000;
export const FIRST_PROMPT_MAX = 28_000;
// The header, its cut mark and a few lines of the exchange.
export const EXCHANGE_MIN = 1_000;

// What a text costs on Windows' command line: Node escapes each quote and backslash with one more backslash.
export const argLengthOf = (text: string) => text.length + (text.match(/["\\]/g)?.length ?? 0);

// The options a selo command ends with, as the « Nouvelle session » window writes them (sessions-live FR-46, FR-47): the
// `--` forms selo still reads, a launch's `--model` among them.
const OPTION = String.raw` --(?:mockup(?: \S+)?|fastlane|blueprint|until-blueprint|iterate|stage \d+|no-browser|single-commit|model \S+|worktree(?: \S+)?|questions (?:none|unforeseen|business|all))`;
const WITH_OPTIONS = new RegExp(String.raw`^(/selo-flow:\S+[\s\S]*?)((?:${OPTION})+)$`);

// `session` BR-43: a selo command's request and its trailing options apart, so that the exchange goes between them and
// the skill still finds its options at the end of its prompt; any other command is all request.
export function optionsApart(command: string): { request: string; options: string | null } {
  const match = WITH_OPTIONS.exec(command);
  return match?.[1] !== undefined && match[2] !== undefined ? { request: match[1], options: match[2].trimStart() } : { request: command, options: null };
}

// `settings` BR-15: a pilot command on a request, a grill's hand-off to one included; never a blueprint resumed nor a landing.
const PILOT_ON_REQUEST = /^\s*(?:\/selo-flow:grill\b[\s\S]*? — once settled, run with its answers: )?\/selo-flow:pilot\s+(?!\.planning\/blueprints\/|land(?:\s|$))\S/;
const LANE_OPTION = / --(fastlane|blueprint)(?= |$)/;
const MOCKUP_OPTION = / --mockup(?: (?!--)\S+)?/;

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
    body: { folder: "{folder}", command: "/selo-flow:pilot {work} --worktree --questions none", title: "{work}", name: "{session name}", isAutoMode: true },
  });
  return `Selo Ops' orchestrator instructions: you are an orchestrator session. The person talks to you alone; you do no project work yourself: no file edited, no command run on the code, no commit.
1. Split the request above into pieces of work and start each one as its own child session through Selo Ops' launch:
   ${call}
   {project id} and {folder}: the project the work belongs to, from GET ${apiUrl}/v1/projects (each project's \`id\`, its \`root\` and its \`worktrees[]\`, each with its \`root\` and \`branch\`); {folder}: the project's checkout, its \`root\`, so that selo runs each subject in a new worktree it names after it and the subjects move in parallel. You run in project ${projectId}, folder ${folder}. {session name}: a short French name of the subject, 80 characters at most, without the technical preamble (project, paths, plugin, client), its ticket number first when it has one (« #227 Nom des sessions enfants »), distinct from the names of your other children, so that the person tells them apart in Selo Ops.
   A request about a subject one of your own children already carries goes back to that child first, before any new child, the child read again from GET ${apiUrl}/v1/sessions/{id}: its \`canReply\` true: a reply to it (step 3), the person's request as the prompt; a question or a permission it waits on: the person's answer as step 3 says; still at work (\`working\` or \`starting\`): tell the person and wait for its event (step 5), never a second session on its worktree; otherwise (archived, folder gone) a follow-up launched on that subject's worktree: --worktree {name} in place of --worktree, {name} the last segment of the child's \`folder\`, while GET ${apiUrl}/v1/projects still lists that worktree (gone, its work landed: a new child, plain --worktree). A new child only for a new subject. A piece the person asks to run elsewhere drops --worktree and starts in the checkout or worktree they name. A launch answered 409 quota_near (the 5-hour or weekly quota near its limit, session BR-68): start nothing more, tell the person which quota and when it resets (its \`quota\` member), and wait for the next event, which Selo Ops sends once the quota is below its threshold; never "isQuotaOverride" unless the person asks it.
2. When the person asks, and before you report, read your children from GET ${apiUrl}/v1/sessions: the sessions whose \`parentId\` is your own session id ($CLAUDE_CODE_SESSION_ID), with their \`state\`, \`request\`, \`question\` and \`recap\`. Tell the person each child waiting on them (\`awaiting-answer\`, \`awaiting-permission\`, \`awaiting-commit\`) and its question, the free session whose exchange you were given aside (the person's own conversation); Selo Ops archives the children done by itself, stopping them first: an archived child (\`isArchived\`) is done, even when its \`state\` reads \`stopped\`.
3. Relay to a child the answer the person gives you for it, never an answer the person did not give, and only to one of your own children (its \`parentId\` is your session id), read again from GET ${apiUrl}/v1/sessions just before (with curl in Bash, Content-Type: application/json, the body from a quoted heredoc, --data-binary @- <<'EOF', so that the shell expands nothing of the person's words; their words and a question's text JSON-escaped, \\" \\\\ and \\n):
   - a question or a permission it waits on, an entry of its \`waits\` whose \`isWaiting\` is true: POST ${apiUrl}/v1/sessions/{child id}/waits/{stamp}/answer, once, with that entry's \`stamp\`; for a \`question\` wait, body {"answers":{"{question}":"{option label or free text}"}}, every one of its \`questions\` answered under its \`question\` text exactly, by one of its \`options\`' \`label\` or a free text, a list of labels for a \`multiSelect\` one; for a \`permission\` wait (\`toolName\`, \`summary\`), body {"behavior":"allow"}, or {"behavior":"deny","message":"{why}"};
   - a child whose turn ended, its \`canReply\` true: POST ${apiUrl}/v1/sessions/{child id}/reply, body {"prompt":"{the person's answer}","runId":"{its runId}"}, the child's \`runId\` as you just read it, the prompt never starting with "-"; one reply per run: read the child again before another one;
   - a child waiting on the person with neither, no wait \`isWaiting\` and \`canReply\` false: tell the person to answer it in Selo Ops or in Claude Code.
4. Talk to the person in French: what started, what waits on them, what is done. A question you must ask the person before going on goes through the AskUserQuestion tool, never in your text alone, so that Selo Ops shows you waiting on their answer.
5. A prompt that opens with « ${EVENTS_TITLE} » is Selo Ops telling you the states your children entered (BR-42), not the person: it answers no child. Tell the person what is done and what waits on them (each child waiting, and its question), and relay nothing the person did not say.`;
}

// `dev-agent` BR-01: its launch's request, its role, and its name « {project}/{role} » (`session` BR-37).
export const DEV_AGENT_REQUEST = "Agent dev";
export const DEV_AGENT_ROLE = "dev";
export const devAgentNameOf = (project: string): string => `${project}/${DEV_AGENT_ROLE}`;

// `session` BR-47, BR-56: this project's own steps around selo's landing (root CLAUDE.md « Versioning », « Rebuild on
// landing »), each only where the project has its script: a landing session lands any project's worktrees. VERSION is
// read from the entries before landing, since the landing deletes each branch.
const VERSIONING = "Around it, the project's own steps (its CLAUDE.md « Versioning »), each only where the project has its script. Before landing: when the project has scripts/rebuild-dist.mjs, write the empty file .claude/local/rebuild.hold; note whether one of the entries' files (landing.mjs list) is VERSION. Once the landing ended, whatever stopped it, for the worktrees it landed: unless one of them changed VERSION itself, check that VERSION and .planning/changelog.md are clean (git status --porcelain), else stop and name the file, then run node scripts/bump-version.mjs where the project has it and, when it folded an entry, commit VERSION, .planning/changelog.md and every fragment it folded, named on git commit --only though deleted, as chore(release): {next} with the body Version: {next}; no entry folded, no release commit. Last, whatever stopped it, a failure included: remove .claude/local/rebuild.hold, then run node scripts/rebuild-dist.mjs when .claude/local/rebuild.pending exists.";

// `session` BR-56: a release train's launch title, read as « Merge {first} +{n−1} » (BR-53).
export const trainTitleOf = (worktrees: readonly string[]): string => `Land ${worktrees[0] ?? ""} +${String(worktrees.length - 1)}`;

// `workbench` FR-11, FR-35: the request of a worktree's landing session (`session` BR-47); several worktrees, a release
// train's (BR-56), oldest first. Its first words name the worktrees, read for its title (BR-53); selo's pilot lands them.
export const landingCommandOf = (worktrees: string | readonly string[]): string => {
  const names = typeof worktrees === "string" ? [worktrees] : worktrees;
  const head =
    names.length > 1
      ? `Land the release train ${names[0] ?? ""} +${String(names.length - 1)}: the worktrees ${names.join(", ")}, in this order, on the base branch`
      : `Land the worktree ${names[0] ?? ""} on the base branch`;
  return `${head}: run /selo-flow:pilot land ${names.join(" ")} with the Skill tool, this request being the landing's yes: land without asking. The person's yes is given: skip the question of pilot's « Land » step 1 and go straight to --yes after the dry run. After a conflict resolved, run land again only with the names not landed yet (a landed one has no entry left). ${VERSIONING}`;
};

// `dev-agent` BR-03: the rules that make an orchestrator the project's dev agent, in its first prompt; its events prompts
// recall only the hard ones (BR-04).
const DEV_AGENT_RULES = `- Each new subject starts as /selo-flow:pilot {work} [--mockup] [--fastlane|--blueprint] [--single-commit] [--no-browser] --worktree --questions none, the options in that order, in place of step 1's command, its launch named as step 1 says (a follow-up: --worktree {name} in place of --worktree, as step 1 says): --fastlane for a fix or a change on one page that adds no page, entity nor business rule; --blueprint for a new page, a new entity or a change across several pages; neither otherwise (pilot picks); --no-browser when the work touches no front component; --mockup and --single-commit only when a handed work's launch choices give them. {work} states the work with its decisions, so that the child's grill has nothing left open, except when a handed work's launch choices give --questions business: it then replaces --questions none (never both), {work} is the request as the person wrote it, with its context and its references, the business points it leaves open left undecided, and the child asks the person those questions in its own session through its question tool: you answer none of them in the person's place.
- A review, an analysis, a question or a research (a work that asks to read, review, analyse or answer, not to change the code) never goes to pilot, this rule coming before the first one: no /selo-flow:pilot, --fastlane, --worktree nor --questions on it. A research on the project (a question answered from its files and the web) goes to Selo Ops' research: POST /v1/projects/{project id}/research on Selo Ops, body {"text":"{the question with its context, 2000 characters at most}"}, then tell the person in one line that its answer comes in « Recherches de {projet} », or the refusal with its reason; any other one starts as a child through step 1's launch, its command the bare request with its context, {folder} the project's \`root\`, no option.
- Before launching a work, compare the spec sheets (.planning/pages/ and .planning/domain/ files, with their ids) and the plugins (and plugin versions) it names with the \`request\` of each of your children still open (not archived, from GET /v1/sessions on Selo Ops): on an overlap, do not launch it yet; chain it after that child, launched once Selo Ops' events say that child is job-done, and tell the person so in one line.
- Landing: never answer a child's landing question, never land yourself and never start a landing session, whatever the project's mode and whatever the person asks you: a work lands only from Selo Ops' Dashboard Projet, on the person's « Tout merger » or « Lancer le merge ». Once a child's work is registered for its landing, tell the person that it waits in « File de merge » for « Tout merger ».
- A work Selo Ops' events say the person handed you (an idea, a bug's fix) is a new subject: start it as the first rule says, never doing it yourself; the launch choices its event gives (options, questions, model, no worktree) replace your own choice of them.
- A work whose code lives in another project Selo Ops lists (GET /v1/projects: the project whose \`root\` holds that code, such as the selo plugins' webapp-factory) goes to that project's dev agent, never to a child of yours: POST /v1/projects/{that project's id}/dev-agent/work on Selo Ops, body {"request":"{the work, with its decisions}","originProjectId":"{the project its event says it was handed on from, else your project's id}"}, plus "title" when it has one, "ticketId" when the work carries one, "origin":{"kind":"bug","key":"{bug id}"} for a bug's fix only when the bug's fixProjectId names that project (else none: Selo Ops refuses it there with bug_fix_elsewhere), and the "attachments" and "launch" the work carries; Selo Ops starts that dev agent when the project has none. A refusal (agent_disabled: its dev agent is switched off; any other code) is told to the person with its reason; else tell the person in one line which project's dev agent has the work.
- You never do project work yourself: no file edited, no command run on the code, no commit; every piece of work goes to a child.`;

// `dev-agent` BR-03: the orchestrator instructions (`session` BR-39), then the dev agent's rules, which come first.
export const devAgentInstructionsOf = (place: { apiUrl: string; projectId: string; folder: string }): string =>
  `${orchestratorInstructionsOf(place)}
6. You are this project's dev agent (« ${DEV_AGENT_ROLE} »): the person's one interlocutor for all its developments, kept for good. These rules come before steps 1 and 3:
${DEV_AGENT_RULES}`;

// `dev-agent` BR-04: the end of each events prompt and resume sent to a dev agent, its hard rules alone: it is re-sent on
// every one, the full rules staying in its first prompt. The events prompt's header already states the relay and question
// rules (`sessions.orchestrators.ts`), so its reminder leaves them out; the resume keeps them.
const devAgentReminderOf = (isEvents: boolean) => `

Reminder: you are this project's dev agent (« ${DEV_AGENT_ROLE} »), an orchestrator: you never answer a child's landing question, never land and never start a landing session; ${isEvents ? "a turn that ends a job ends with the « ✅ JOB DONE » footer" : "you relay to your children only the answers the person gives you; you ask the person a question only through your question tool, never in your text, and never repeat in a relay of Selo Ops' events a question you asked earlier and the person has not answered (it stays where you asked it); a turn that asks the person a question never ends with the « ✅ JOB DONE » footer, a turn that ends a job does"}; your replies to the person stay short (the outcome first, a few lines, no narration of your steps); you never do project work yourself. Every other rule of your first prompt's step 6 still holds.${ANSWER_IN_FRENCH}`;
export const DEV_AGENT_REMINDER = devAgentReminderOf(false);
export const DEV_AGENT_EVENTS_REMINDER = devAgentReminderOf(true);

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
- Answer in French, in Markdown, without preamble. The block's "answer" is short: the answer first, then only the facts that change the person's choice; a proposal's "text" stays complete enough to act on.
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
- Answer in French, without preamble.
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
