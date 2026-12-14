import { z } from "zod";

// Apart from settings.schema.ts, which the launch and sessions contracts import through no cycle.

export const MODELS = ["opus", "sonnet", "haiku", "fable"] as const;
// `settings` BR-11: the model a launch names, null for « Selon Claude Code » (no `--model`: Claude Code's own applies).
export const launchModelSchema = z.enum(MODELS).nullable().meta({ id: "LaunchModel" });
// `settings` BR-12: an agent's model, « default » following « Modèle des sessions ».
export const agentModelSchema = z.enum([...MODELS, "default"]).nullable().meta({ id: "AgentModel" });
export type LaunchModel = z.infer<typeof launchModelSchema>;
export type AgentModel = z.infer<typeof agentModelSchema>;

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
// `settings` BR-18: « Archivées récentes », the whole days an archived session stays in the sessions' list, 3 while never set.
export const ARCHIVED_DAYS_KEY = "archivedDays";
export const archivedDaysSchema = z.number().int().min(0).max(365);
export const archivedDaysOf = (stored: unknown): number => archivedDaysSchema.safeParse(stored).data ?? 3;
// `settings` BR-19: « Seuil de quota », the used share in percent of the 5-hour or the weekly window from which Selo Ops
// starts nothing on its own (`session` BR-68), 90 while never set.
export const QUOTA_THRESHOLD_KEY = "quotaThreshold";
export const quotaThresholdSchema = z.number().int().min(1).max(100);
export const quotaThresholdOf = (stored: unknown): number => quotaThresholdSchema.safeParse(stored).data ?? 90;
// A branch name git takes, never an option (as the plugin's settings.mjs reads SELO_TARGET); here, out of the schema
// module, so that a launch checks its `--target` without registering the settings routes earlier (`openapi.json` order).
export const isBranchName = (name: string) => /^[\w][\w./-]*$/u.test(name) && !name.includes("..") && !name.endsWith(".lock") && !name.endsWith("/");
