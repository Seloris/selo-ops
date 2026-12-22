// `session` BR-75: a session's title, computed on each read from what Selo Ops knows of it, never stored.

export interface TitleFacts {
  // BR-37: the name the person or Selo Ops gave it.
  name: string | null;
  // `ticket` BR-11: the ticket it is linked to.
  ticket: { id: number; title: string } | null;
  // BR-53, BR-56: « Merge {worktree} » or « Merge {first} +{n−1} » for a landing, else null.
  landing: string | null;
  // The title of the blueprint its runs name.
  blueprint: string | null;
  // Its first request (its launch's, else its first main run's not one of Selo Ops' own prompts), as the export gives it.
  request: { text: string; isImage: boolean };
}

const TITLE_MAX = 60;

// BR-53, BR-56: a landing's command (« Land the worktree {worktree} … ») or launch title (« Land {worktree} »); a release
// train's (« Land the release train {worktree} +{n} … », « Land {worktree} +{n} ») gives « {worktree} +{n} ».
const LANDING_REQUEST = /^Land (?:the worktree (\S+) |the release train (\S+ \+\d+):|(\S+(?: \+\d+)?)$)/;

export function landingTitleOf(request: string): string | null {
  const match = LANDING_REQUEST.exec(request);
  const worktree = match?.[1] ?? match?.[2] ?? match?.[3];
  return worktree === undefined ? null : `Merge ${worktree}`;
}

// A selo command's options, with their value when they take one; only a run of them ending the prompt is dropped, never a
// « --word » inside a sentence. `--step-by-step`, gone, still ends old requests.
const OPTION = String.raw`--(?:single-commit|guided-review|step-by-step|no-browser|fastlane|blueprint|until-blueprint|iterate|yes|(?:questions|model|effort|stage)\s+\S+|(?:worktree|mockup)(?:\s+(?!--)\S+)?)`;
const TRAILING_OPTIONS = new RegExp(String.raw`(?:^|\s+)${OPTION}(?:\s+${OPTION})*\s*$`);
// A request that is only a blueprint's path reads as the blueprint's name: its file's name without its date and extension.
const BLUEPRINT_PATH = /^\S*\.planning\/blueprints\/(?:\d{4}-\d{2}-\d{2}-)?([^/\s]+)\.md$/;

// The request without its leading slash command, its trailing options and its attached files' references, its first sentence only.
export function requestTitleOf({ text, isImage }: TitleFacts["request"]): string {
  const bare = text
    .replace(/\s*\[attached: [^\]]*(\]|$)/g, "")
    .trim()
    .replace(/^\/[\w-]+(?::[\w-]+)?(?=\s|$)\s*/, "")
    .replace(TRAILING_OPTIONS, "")
    .trim();
  const blueprint = BLUEPRINT_PATH.exec(bare)?.[1];
  if (blueprint !== undefined) return blueprint;
  const sentence = (/^[^\n]*?[.?!](?=\s)/.exec(bare)?.[0] ?? bare.split("\n")[0] ?? "").trim();
  if (sentence !== "") return sentence;
  return isImage ? "Image seule, sans texte" : "Demande non lisible dans l’export";
}

// Cut at a word within 60 characters, « … » included.
function cut(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= TITLE_MAX) return line;
  const head = line.slice(0, TITLE_MAX - 1);
  const space = head.lastIndexOf(" ");
  return `${(space > TITLE_MAX / 2 ? head.slice(0, space) : head).trimEnd()}…`;
}

export function titleOf({ name, ticket, landing, blueprint, request }: TitleFacts): string {
  const tag = ticket === null ? null : `#${String(ticket.id)}`;
  // A name already holding « #{n} » as a word, anywhere, is not prefixed again.
  const holdsTag = (text: string) => tag !== null && new RegExp(`(^|[^\\w#])${tag}(?!\\w)`).test(text);
  const named = name === null ? null : tag === null || holdsTag(name) ? name : `${tag} ${name}`;
  const ticketTitle = ticket === null ? null : `${tag ?? ""} ${ticket.title}`;
  return cut(named ?? landing ?? ticketTitle ?? blueprint ?? requestTitleOf(request));
}
