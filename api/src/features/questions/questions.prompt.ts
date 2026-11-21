// A question's prompt to the project's researcher (`question` BR-01, BR-03, `researcher` BR-03): written in English, the
// answer asked in French by its instructions.

export const PRESETS = ["explain"] as const;
export type Preset = (typeof PRESETS)[number];
export const TARGET_KINDS = ["blueprint", "sheet", "specs", "project"] as const;
export type TargetKind = (typeof TARGET_KINDS)[number];

const PRESET_INSTRUCTIONS: Record<Preset, string> = {
  explain: "Explain quickly, in plain words, what this file says and why. Keep it brief.",
};

const TARGETS: Record<TargetKind, string> = {
  blueprint: "the selo blueprint",
  sheet: "the selo spec (a page spec or a domain sheet)",
  specs: "all the selo specs of the project: every page spec under `.planning/pages/` and every domain sheet under `.planning/domain/`; read them all and answer from them",
  project: "the whole project",
};

// `path`: relative to `folder`, the checkout holding the file (`question` BR-01).
export function promptOf({ id, kind, folder, path, preset, text }: { id: string; kind: TargetKind; folder: string; path: string | null; preset: Preset | null; text: string | null }): string {
  const target = path === null ? TARGETS[kind] : `${TARGETS[kind]} at \`${path}\` in the checkout \`${folder}\``;
  const question = preset === null ? (text ?? "") : PRESET_INSTRUCTIONS[preset];
  return [`Selo Ops: question ${id}, about ${target}.`, "", "Question:", question, "", "End your reply with its fenced block, as your instructions say, naming this question's id."].join("\n");
}
