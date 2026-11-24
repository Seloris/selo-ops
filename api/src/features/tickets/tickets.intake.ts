import { z } from "zod";
import { TICKET_TYPES, type TicketSuggestion } from "./tickets.schema.js";

// `ticket` BR-03: Auto's one run, from the text typed and the images attached, the fiche in French; reading images takes
// a turn per tool call and the images' tokens, hence the longer wait.
export const INTAKE_TIMEOUT_MS = 20_000;
export const INTAKE_IMAGES_TIMEOUT_MS = 60_000;

export function intakePromptOf(text: string, images: string[] = []): string {
  const shown =
    images.length === 0
      ? []
      : ["", "Images attached to the note (screenshots or pictures): read each one with the Read tool, and use what they show for the type, the title and the fields (a bug's steps, expected and observed results, where):", ...images];
  return [
    "Sort this note about a software project into one ticket. Answer with one JSON object and nothing else, its texts in French:",
    '{"type": "dev" | "idea" | "bug", "reason": "one sentence on why this type", "title": "one line, at most 80 characters", "fields": {…}}',
    'type "bug" when it describes a behaviour that differs from the one expected; "dev" when it asks for a change or a feature to build now; "idea" when it is a thought to keep for later.',
    'fields for "bug": "steps" (the steps to reproduce, one per line, numbered), "expected", "observed", "where" (the page or zone); for "dev": "description"; for "idea": "text" and "scope" (the page or zone, else "app"). Leave out a field the note does not tell.',
    "",
    "Note:",
    text,
    ...shown,
  ].join("\n");
}

const field = z.string().trim().min(1).max(4000).optional();
const answerSchema = z.object({
  type: z.enum(TICKET_TYPES),
  reason: z.string().trim().max(400).default(""),
  title: z.string().trim().min(1).max(200),
  fields: z.object({ description: field, text: field, scope: z.string().trim().min(1).max(100).optional(), steps: field, expected: field, observed: field, where: z.string().trim().min(1).max(200).optional() }).default({}),
});

// Anything but one object of that shape reads as no suggestion; the title kept to one line.
export function parseSuggestion(answer: string, model: string): Omit<TicketSuggestion, "tokens"> | null {
  const json = /\{[\s\S]*\}/.exec(answer)?.[0];
  if (json === undefined) return null;
  try {
    const parsed = answerSchema.safeParse(JSON.parse(json));
    if (!parsed.success) return null;
    const fields = Object.fromEntries(Object.entries(parsed.data.fields).filter(([, v]) => v !== undefined)) as TicketSuggestion["fields"];
    return { type: parsed.data.type, reason: parsed.data.reason, title: parsed.data.title.replace(/\s+/g, " ").slice(0, 200), fields, model };
  } catch {
    return null;
  }
}
