import type { ConversationMessage } from "../sessions/sessions.schema.js";
import { EVENTS_TITLE } from "../sessions/sessions.orchestrators.js";

// `session` BR-43: the first prompt is an argument of `claude`, under Windows' 32 767 characters of command line.
export const EXCHANGE_MAX = 10_000;
export const FIRST_PROMPT_MAX = 28_000;
// The header, its cut mark and a few lines of the exchange.
export const EXCHANGE_MIN = 1_000;

// What a text costs on Windows' command line: Node escapes each quote and backslash with one more backslash.
export const argLengthOf = (text: string) => text.length + (text.match(/["\\]/g)?.length ?? 0);

// The options a selo command ends with, as the « Nouvelle session » window writes them (sessions-live FR-46, FR-47), or
// in their `--` form.
const OPTION = String.raw` (?:— |--)(?:mockup(?: \S+)?|fastlane|blueprint|until[ -]blueprint|iterate|stage \d+|no[ -]browser|worktree(?: \S+)?|questions (?:none|unforeseen|business|all)|autonomous)`;
const WITH_OPTIONS = new RegExp(String.raw`^(/selo-flow:\S+[\s\S]*?)((?:${OPTION})+)$`);

// `session` BR-43: a selo command's request and its trailing options apart, so that the exchange goes between them and
// the skill still finds its options at the end of its prompt; any other command is all request.
export function optionsApart(command: string): { request: string; options: string | null } {
  const match = WITH_OPTIONS.exec(command);
  return match?.[1] !== undefined && match[2] !== undefined ? { request: match[1], options: match[2].trimStart() } : { request: command, options: null };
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
// orchestrator's instructions give it (BR-39); `parent`: another session's id placeholder named instead (`bug-monitor` BR-08).
export function launchCallOf({ apiUrl, projectId, body, parent }: { apiUrl: string; projectId: string; body: Record<string, unknown>; parent?: string }): string {
  const json = JSON.stringify({ ...body, parentSessionId: parent ?? "$CLAUDE_CODE_SESSION_ID" });
  // A named parent needs no expansion: a quoted heredoc then keeps a backtick or a `$` of the body from the shell.
  const how =
    parent === undefined
      ? `printf '%s' "{body}" | curl -s -X POST {url} -H 'Content-Type: application/json' --data-binary @-, the body in double quotes, its inner quotes escaped, so that the shell puts your own session id in place of $CLAUDE_CODE_SESSION_ID and Selo Ops lists the session under yours; never type that id yourself`
      : `curl -s -X POST {url} -H 'Content-Type: application/json' --data-binary @- <<'EOF', the body as plain JSON on the lines after it, then EOF, so that the shell expands nothing of it and Selo Ops lists the session under ${parent}`;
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
   A request about a subject one of your own children already carries goes back to that child first, before any new child, the child read again from GET ${apiUrl}/v1/sessions (step 2): its \`canReply\` true: a reply to it (step 3), the person's request as the prompt; a question or a permission it waits on: the person's answer as step 3 says; still at work (\`working\` or \`starting\`): tell the person and wait for its event (step 5), never a second session on its worktree; otherwise (archived, folder gone) a follow-up launched on that subject's worktree: --worktree {name} in place of --worktree, {name} the last segment of the child's \`folder\`, while GET ${apiUrl}/v1/projects still lists that worktree (gone, its work landed: a new child, plain --worktree). A new child only for a new subject. A piece the person asks to run elsewhere drops --worktree and starts in the checkout or worktree they name.
2. When the person asks, and before you report, read your children from GET ${apiUrl}/v1/sessions: the sessions whose \`parentId\` is your own session id ($CLAUDE_CODE_SESSION_ID), with their \`state\`, \`request\`, \`question\` and \`recap\`. Tell the person each child waiting on them (\`awaiting-answer\`, \`awaiting-permission\`, \`awaiting-commit\`) and its question, the free session whose exchange you were given aside (the person's own conversation); Selo Ops archives the children done by itself, stopping them first: an archived child (\`isArchived\`) is done, even when its \`state\` reads \`stopped\`.
3. Relay to a child the answer the person gives you for it, never an answer the person did not give, and only to one of your own children (its \`parentId\` is your session id), read again from GET ${apiUrl}/v1/sessions just before (with curl in Bash, Content-Type: application/json, the body from a quoted heredoc, --data-binary @- <<'EOF', so that the shell expands nothing of the person's words; their words and a question's text JSON-escaped, \\" \\\\ and \\n):
   - a question or a permission it waits on, an entry of its \`waits\` whose \`isWaiting\` is true: POST ${apiUrl}/v1/sessions/{child id}/waits/{stamp}/answer, once, with that entry's \`stamp\`; for a \`question\` wait, body {"answers":{"{question}":"{option label or free text}"}}, every one of its \`questions\` answered under its \`question\` text exactly, by one of its \`options\`' \`label\` or a free text, a list of labels for a \`multiSelect\` one; for a \`permission\` wait (\`toolName\`, \`summary\`), body {"behavior":"allow"}, or {"behavior":"deny","message":"{why}"};
   - a child whose turn ended, its \`canReply\` true: POST ${apiUrl}/v1/sessions/{child id}/reply, body {"prompt":"{the person's answer}","runId":"{its runId}"}, the child's \`runId\` as you just read it, the prompt never starting with "-"; one reply per run: read the child again before another one;
   - a child waiting on the person with neither, no wait \`isWaiting\` and \`canReply\` false: tell the person to answer it in Selo Ops or in Claude Code.
4. Talk to the person in French, briefly: what started, what waits on them, what is done. A question you must ask the person before going on goes through the AskUserQuestion tool, never in your text alone, so that Selo Ops shows you waiting on their answer.
5. A prompt that opens with « ${EVENTS_TITLE} » is Selo Ops telling you the states your children entered (BR-42), not the person: it answers no child. Tell the person briefly what is done and what waits on them (each child waiting, and its question), and relay nothing the person did not say.`;
}

// `dev-agent` BR-01: its launch's request, its role, and its name « {project}/{role} » (`session` BR-37).
export const DEV_AGENT_REQUEST = "Agent dev";
export const DEV_AGENT_ROLE = "dev";
export const devAgentNameOf = (project: string): string => `${project}/${DEV_AGENT_ROLE}`;

const RULES_OF = "following the sections « Who lands » and « Where commits go » of selo-flow's reference/rules.md (read it in the greatest version folder of ~/.claude/plugins/cache/selo/selo-flow/, versions compared numerically, 3.10.0 above 3.9.0; never an older version's rules, never the old selo plugin)";

// `session` BR-56: a release train's request, its worktrees oldest first; the hold and the rebuild are this project's
// tooling (root CLAUDE.md « Rebuild on landing »), done only where the project has it.
const trainCommandOf = (worktrees: readonly string[]): string =>
  `Land the release train ${worktrees[0] ?? ""} +${String(worktrees.length - 1)}: the worktrees ${worktrees.join(", ")}, in this order, on the base branch, ${RULES_OF} and the project's CLAUDE.md « Versioning », as one landing session. First, when the project has scripts/rebuild-dist.mjs, write the empty file .claude/local/rebuild.hold. Then for each worktree in turn, its entry read with its landing.mjs list, run step 4 in full without its version bump and with no Version: line: check the commit, squash it into its own commit, remove the worktree and its branch, and remove the entry. A branch that conflicts stops the train on it: resolve the conflict in its worktree as a developer would (read both intents, run the suites again, squash the branch again, register its entry again with landing.mjs add), and leave it and the worktrees after it for a later merge. Then, whatever stopped it, once for the branches landed: unless one of them changed VERSION itself, run the project's version bump (node scripts/bump-version.mjs where the project has it) and, when it folded an entry, commit VERSION, .planning/changelog.md and every fragment it folded, named on git commit --only though deleted, as chore(release): {next} with the body Version: {next}; no entry folded, no release commit. Last, whatever stopped it, a failure included: remove .claude/local/rebuild.hold, then run node scripts/rebuild-dist.mjs when .claude/local/rebuild.pending exists. Take the technical choices alone and ask the person only a business choice; never forcing; this request being the landing's yes: land without asking.`;

// `session` BR-56: a release train's launch title, read as « Merge {first} +{n−1} » (BR-53).
export const trainTitleOf = (worktrees: readonly string[]): string => `Land ${worktrees[0] ?? ""} +${String(worktrees.length - 1)}`;

// `dev-agent` BR-03, `workbench` FR-11: the request of a worktree's landing session (`session` BR-47), whoever starts it;
// several worktrees, a release train's (BR-56).
export const landingCommandOf = (worktrees: string | readonly string[]): string => {
  if (typeof worktrees !== "string" && worktrees.length > 1) return trainCommandOf(worktrees);
  const worktree = typeof worktrees === "string" ? worktrees : (worktrees[0] ?? "");
  return `Land the worktree ${worktree} on the base branch, ${RULES_OF} and running its step 4 in full, the entry read with its landing.mjs list: check the commit; resolve a conflict in the worktree as a developer would (read both intents, run the suites again, squash the branch again), take the technical choices alone and ask the person only a business choice; then squash, commit, remove the worktree and its branch, and remove the entry; never forcing; this request being the landing's yes: land without asking.`;
};

// `dev-agent` BR-03: the rules that make an orchestrator the project's dev agent, restated at the end of each events
// prompt (BR-04), so that a dev agent whose context was compacted still follows them.
const DEV_AGENT_RULES = `- Each new subject starts as /selo-flow:pilot {work} [--fastlane|--blueprint] [--no-browser] --worktree --questions none, the options in that order, in place of step 1's command (a follow-up: --worktree {name} in place of --worktree, as step 1 says): --fastlane for a fix or a change on one page that adds no page, entity nor business rule; --blueprint for a new page, a new entity or a change across several pages; neither otherwise (pilot picks); --no-browser when the work touches no front component. {work} states the work with its decisions, so that the child's grill has nothing left open.
- Landing: never answer a child's landing question and never land yourself: a session in a worktree cannot run git on the project's checkout. A Land line of Selo Ops' events gives you a worktree to land and what to do: start its landing child now, or ask the person first through your question tool and start it on their yes (that answer, or Selo Ops' event of their « Lander », whichever comes first: one landing either way). One landing child at a time for the project: the next only once the previous one ended. Start it through Selo Ops' launch as step 1 does, {folder} the project's checkout (its \`root\`), without --worktree, in auto mode, its title Land {worktree}, "landing":"{worktree}" added to its body, its command: ${landingCommandOf("{worktree}")} ({worktree}: the worktree the Land line names.) A Release train line gives you several worktrees to land as one release train: one landing child for all of them, now or on the person's one yes for the whole train, as the line says, with the title, the body and the command it gives. A launch refused with landing_launched: a landing session already started for that commit (the person's own, from the Dashboard Projet); start none. A train's launch refused with landing_launched, landing_not_ready, landing_orphan or a 404: its detail names the worktree; start the train again without it, and when one worktree is left, start its single landing instead, with the title, the body and the command above for one worktree. A launch refused with landing_running: another landing session of the project runs; start this one once that one ended. Then tell the person. Your landing child shows in Selo Ops' sessions under the session that developed the work when Selo Ops finds it (its \`parentId\` then that session's, not yours): it is still your own child, its events come to you, and steps 2 and 3 hold for it, known by the \`sessionId\` your launch returned, else by its \`isLanding\` and its title Land {worktree}.
- A work Selo Ops' events say the person handed you (an idea, a bug's fix) is a new subject: start it as the first rule says, never doing it yourself.
- You never do project work yourself: no file edited, no command run on the code, no commit; every piece of work goes to a child.`;

// `dev-agent` BR-03: the orchestrator instructions (`session` BR-39), then the dev agent's rules, which come first.
export const devAgentInstructionsOf = (place: { apiUrl: string; projectId: string; folder: string }): string =>
  `${orchestratorInstructionsOf(place)}
6. You are this project's dev agent (« ${DEV_AGENT_ROLE} »): the person's one interlocutor for all its developments, kept for good. These rules come before steps 1 and 3:
${DEV_AGENT_RULES}`;

// `dev-agent` BR-04: the end of each events prompt sent to a dev agent.
export const DEV_AGENT_REMINDER = `

Reminder: you are this project's dev agent (« ${DEV_AGENT_ROLE} »), an orchestrator: the person talks to you alone, you relay to your children only the answers the person gives you, you ask the person a question only through your question tool, never in your text, you never repeat in a relay of Selo Ops' events a question you asked earlier and the person has not answered (it stays where you asked it), a turn that asks the person a question never ends with the « ✅ JOB DONE » footer, and:
${DEV_AGENT_RULES}`;

// `researcher` BR-01: its role and its name « {project}/researcher » (`session` BR-37).
export const RESEARCHER_ROLE = "researcher";
export const researcherNameOf = (project: string): string => `${project}/${RESEARCHER_ROLE}`;
// `researcher` BR-03: the fenced block of its reply to a question, read by Selo Ops.
export const RESEARCH_ANSWER_FENCE = "research-answer";

// `researcher` BR-03: its first prompt; `isSeloOps`: Selo Ops' own project, the only one whose proposals may be « Bug ».
export const researcherInstructionsOf = ({ isSeloOps }: { isSeloOps: boolean }): string =>
  `Selo Ops' researcher instructions: you are this project's researcher (« ${RESEARCHER_ROLE} »), the person's one interlocutor for its questions and research. Selo Ops sends you the project's questions one at a time, each in its own prompt naming its id.
- You only read and search: read and search the project's files, and search the web when the question needs it. Never write or edit a file, never start a session, never commit, never run a command that changes anything.
- Answer in French, in Markdown, without preamble.
- Your reply to a question ends with one fenced block \`\`\`${RESEARCH_ANSWER_FENCE} holding one JSON object, nothing else in the block, keys in English, texts in French:
  {"questionId": "{the question's id}", "answer": "Markdown: your answer", "proposals": [{"kind": ${isSeloOps ? `"development" | "idea" | "bug"` : `"development" | "idea"`}, "title": "…", "text": "…"}]}
  "proposals" is empty when the answer suffices. "development" when you found development to do (a change, a fix, a feature): its text states the work so that a developer can start it; else "idea" for an idea worth noting${isSeloOps ? `, or "bug" for a defect of Selo Ops or selo` : `; a defect of this project is a "development"`}. Selo Ops reads that block: a missing key, another id or another shape is a reply it cannot read.`;

// `qa` BR-06: the qa-tester's role and name « {project}/qa-tester » (`session` BR-37).
export const QA_TESTER_ROLE = "qa-tester";
export const qaTesterNameOf = (project: string): string => `${project}/${QA_TESTER_ROLE}`;
// Its first prompt, before its recette's when a recette wakes it.
export const QA_TESTER_INSTRUCTIONS = `Selo Ops' qa-tester instructions: you are this project's qa-tester (« ${QA_TESTER_ROLE} »). Selo Ops sends you the project's recettes one at a time, each in its own prompt with its rules; you run each one alone to the end. Without a recette, reply in one short French line that you wait for one.`;

// `qa` BR-01: a recette's name « {project}/qa » (`session` BR-37).
export const QA_ROLE = "qa";
export const qaNameOf = (project: string): string => `${project}/${QA_ROLE}`;
export const QA_WORKTREE = "qa";
// `qa` BR-04: the fenced block of the report, read by Selo Ops from the recette's last message.
export const QA_REPORT_FENCE = "qa-report";

// `qa` BR-01 to BR-04: a recette's first prompt, selo's browser test, ` --worktree qa` last since `try` reads it at the end.
export function qaCommandOf({ mode, request }: { mode: "targeted" | "free"; request: string | null }): string {
  const what =
    mode === "targeted"
      ? `Recette « Ciblée »: test what the person's text below names, and nothing else.\nThe person's text:\n${request ?? ""}`
      : `Recette « Libre »: test the whole app, page by page, from its page specs (.planning/pages/*.md) and its domain sheets, to find bugs. Read the clock (\`date\`) before anything else; start no new check 30 minutes after that time, then write your report.`;
  return `/selo-flow:try ${what}

The recette's rules, which come before the skill's own:
- You run alone to the end: ask the person nothing (no question tool), edit no file of the project, commit nothing, start no session.
- You test the base branch as committed (base_branch of selo.yaml), in the project's worktree « ${QA_WORKTREE} » (the option below), on its slot, never in the base checkout. Once in it, bring it to the base branch: git merge --ff-only refs/heads/{base branch}. If the person's text names another worktree of the project, that worktree wins over the option below: test it instead, as it is, entered in place of « ${QA_WORKTREE} ».
- A check you cannot run (the app not starting, no test account, the slot busy past selo's wait, no browser, the worktree not brought up to date) is « Bloqué », its reason in « observed ».
- Your last message ends with your report, right before the done footer: a summary in French, then one fenced block \`\`\`${QA_REPORT_FENCE} holding one JSON object, nothing else in the block, keys in English, texts in French:
  {"summary": "…", "checks": [{"title": "…", "verdict": "passed" | "failed" | "blocked", "steps": ["…"], "expected": "…", "observed": "…", "evidence": "Markdown: screenshots' paths, console errors, text read", "severity": "blocker" | "major" | "minor" | null}]}
  One check per thing tested; "severity" for a "failed" check only, null otherwise. Selo Ops reads that block: a missing key or another shape is a report it cannot read.
 --worktree ${QA_WORKTREE}`;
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
