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
// `settings` BR-15: « Forcer pilot en fastlane », off while never set.
export const FORCE_FASTLANE_KEY = "forceFastlane";
