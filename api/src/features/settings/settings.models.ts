import { z } from "zod";

// Apart from settings.schema.ts, which the launch and sessions contracts import through no cycle.

export const MODELS = ["opus", "sonnet", "haiku", "fable"] as const;
// `settings` BR-11: the model a launch names, null for « Selon Claude Code » (no `--model`: Claude Code's own applies).
export const launchModelSchema = z.enum(MODELS).nullable().meta({ id: "LaunchModel" });
// `settings` BR-12: an agent's model, « default » following « Modèle des sessions ».
export const agentModelSchema = z.enum([...MODELS, "default"]).nullable().meta({ id: "AgentModel" });
export type LaunchModel = z.infer<typeof launchModelSchema>;
export type AgentModel = z.infer<typeof agentModelSchema>;
// `settings` BR-02: the efforts Claude Code takes, copied from the selo plugin's scripts/manifest.mjs (EFFORTS): keep in
// step with it. `session` BR-50: the one a launch names, as `--effort` takes it.
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export const launchEffortSchema = z.enum(EFFORTS).meta({ id: "LaunchEffort" });
export type LaunchEffort = z.infer<typeof launchEffortSchema>;

// `settings` BR-14: the model of a ticket's intake (`ticket` BR-03).
export const TICKET_MODELS = ["haiku", "sonnet"] as const;
export const ticketModelSchema = z.enum(TICKET_MODELS).meta({ id: "TicketModel" });
export type TicketModel = z.infer<typeof ticketModelSchema>;
export const TICKET_MODEL_KEY = "ticketModel";
export const ticketModelOf = (stored: unknown): TicketModel => (stored === "sonnet" ? "sonnet" : "haiku");
// `settings` BR-20: « Nettoyer les worktrees mergés automatiquement », on while never set.
export const AUTO_CLEANUP_KEY = "autoCleanup";
export const isAutoCleanupOf = (stored: unknown): boolean => stored !== false;
// `settings` BR-17: « Sons », the sound of each of the three events (« Attend ta réponse », « Review attendue », « Arrêtée
// ou bloquée »), their switches, the shared volume and « Ne pas déranger », kept whole in one row; a row that no longer
// parses reads as the defaults.
export const SOUNDS_KEY = "sounds";
export const SOUND_IDS = ["chime", "bell", "pop", "ding", "alert", "low"] as const;
const soundEventSchema = z.strictObject({ on: z.boolean(), sound: z.enum(SOUND_IDS) });
export const soundsSchema = z
  .strictObject({ waiting: soundEventSchema, review: soundEventSchema, failed: soundEventSchema, volume: z.number().int().min(0).max(100), quiet: z.boolean() })
  .meta({ id: "SoundSettings" });
export type SoundSettings = z.infer<typeof soundsSchema>;
export const DEFAULT_SOUNDS: SoundSettings = {
  waiting: { on: true, sound: "alert" },
  review: { on: true, sound: "alert" },
  failed: { on: true, sound: "low" },
  volume: 60,
  quiet: false,
};
// A row saved before « Review attendue » holds its « Job done » event as `done`: read for it.
const renamedDone = (stored: unknown): unknown => {
  if (typeof stored !== "object" || stored === null || !("done" in stored) || "review" in stored) return stored;
  const { done, ...rest } = stored;
  return { ...rest, review: done };
};
export const soundsOf = (stored: unknown): SoundSettings => soundsSchema.safeParse(renamedDone(stored)).data ?? DEFAULT_SOUNDS;
// `settings` BR-36: « Éditeur de code », kept whole in one row; each value that no longer reads as one of these reads as its
// own default.
export const EDITOR_KEY = "editor";
export const EDITOR_THEMES = ["selo-ops", "dark-plus", "light-plus", "monokai", "github-dark", "high-contrast"] as const;
export const editorSchema = z
  .strictObject({
    theme: z.enum(EDITOR_THEMES),
    fontSize: z.number().int().min(11).max(20),
    // « Suivre le projet », else 2 or 4 spaces.
    tabSize: z.union([z.literal("project"), z.literal(2), z.literal(4)]),
    isWordWrap: z.boolean(),
    hasMinimap: z.boolean(),
    diff: z.enum(["side-by-side", "inline"]),
    keys: z.enum(["vscode", "vim"]),
    isFormatOnValidate: z.boolean(),
  })
  .meta({ id: "EditorSettings" });
export type EditorSettings = z.infer<typeof editorSchema>;
export const DEFAULT_EDITOR: EditorSettings = { theme: "selo-ops", fontSize: 13, tabSize: "project", isWordWrap: false, hasMinimap: true, diff: "side-by-side", keys: "vscode", isFormatOnValidate: true };
export function editorOf(stored: unknown): EditorSettings {
  const row = typeof stored === "object" && stored !== null ? (stored as Record<string, unknown>) : {};
  const valueOf = <K extends keyof EditorSettings>(key: K): EditorSettings[K] => (editorSchema.shape[key].safeParse(row[key]).data as EditorSettings[K] | undefined) ?? DEFAULT_EDITOR[key];
  return { theme: valueOf("theme"), fontSize: valueOf("fontSize"), tabSize: valueOf("tabSize"), isWordWrap: valueOf("isWordWrap"), hasMinimap: valueOf("hasMinimap"), diff: valueOf("diff"), keys: valueOf("keys"), isFormatOnValidate: valueOf("isFormatOnValidate") };
}
// `settings` BR-18: « Archivées récentes », the whole days an archived session stays in the sessions' list, 3 while never set.
export const ARCHIVED_DAYS_KEY = "archivedDays";
export const archivedDaysSchema = z.number().int().min(0).max(365);
export const archivedDaysOf = (stored: unknown): number => archivedDaysSchema.safeParse(stored).data ?? 3;
// `settings` BR-19: « Seuil de quota », the used share in percent of the 5-hour or the weekly window from which Selo Ops
// starts nothing on its own (`session` BR-68), 90 while never set.
export const QUOTA_THRESHOLD_KEY = "quotaThreshold";
export const quotaThresholdSchema = z.number().int().min(1).max(100);
export const quotaThresholdOf = (stored: unknown): number => quotaThresholdSchema.safeParse(stored).data ?? 90;
