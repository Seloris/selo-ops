import { HOME_NOTE } from "../projects/projects.home.js";
import { cut } from "../sessions/sessions.orchestrators.js";

// A question's prompt to the project's researcher (`question` BR-01, BR-03, `researcher` BR-03): written in English, the
// answer asked in French by its instructions.

export const PRESETS = ["explain"] as const;
export type Preset = (typeof PRESETS)[number];
// `session`: a bug research on a session (`researcher` BR-07), its path the session's id, never listed among the questions.
export const TARGET_KINDS = ["blueprint", "sheet", "specs", "project", "session"] as const;
export type TargetKind = (typeof TARGET_KINDS)[number];

// `researcher` BR-11: a quick question's title, as the page shows it (`projects` FR-21).
export const PRESET_TITLES: Record<Preset, string> = {
  explain: "Explique-moi vite",
};

export const PRESET_INSTRUCTIONS: Record<Preset, string> = {
  explain: "Explain quickly, in plain words, what this file says and why. Keep it brief.",
};

const TARGETS: Record<TargetKind, string> = {
  blueprint: "the selo blueprint",
  sheet: "the selo spec (a page spec or a domain sheet)",
  specs: "all the selo specs of the project: every page spec under `.planning/pages/` and every domain sheet under `.planning/domain/` (" + HOME_NOTE + "); read them all and answer from them",
  project: "the whole project",
  session: "a session of the project",
};

const line = (label: string, text: string | null, max: number) => `${label}: ${cut((text ?? "").replace(/\s+/g, " ").trim(), max) || "(none)"}`;

// `researcher` BR-07: the person's text, then the session as read at the report; each fact bounded, so that the first
// prompt stays within a command line (`session` BR-43).
export function bugReportPromptOf({
  id,
  text,
  session,
  project,
}: {
  id: string;
  text: string;
  session: { id: string; name: string | null; request: string; folder: string; recap: string | null };
  project: { name: string; root: string };
}): string {
  return [
    `Selo Ops: bug report ${id}.`,
    "",
    "The person's text:",
    text,
    "",
    `Session ${cut(session.id, 200)} (« ${cut(session.name ?? session.request, 300)} »)`,
    line("Project", `${project.name} (${project.root})`, 600),
    line("Folder", session.folder, 500),
    line("Recap", session.recap, 1_500),
    "",
    "End your reply with its fenced block, as your instructions say, naming this report's id.",
  ].join("\n");
}

// `path`: relative to `folder`, the checkout holding the file (`question` BR-01).
export function promptOf({ id, kind, folder, path, preset, text }: { id: string; kind: TargetKind; folder: string; path: string | null; preset: Preset | null; text: string | null }): string {
  const target = path === null ? TARGETS[kind] : `${TARGETS[kind]} at \`${path}\` in the checkout \`${folder}\``;
  const question = preset === null ? (text ?? "") : PRESET_INSTRUCTIONS[preset];
  return [`Selo Ops: question ${id}, about ${target}.`, "", "Question:", question, "", "End your reply with its fenced block, as your instructions say, naming this question's id."].join("\n");
}
