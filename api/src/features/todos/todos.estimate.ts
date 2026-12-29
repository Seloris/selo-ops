import { z } from "zod";
import { jsonSchemaOf } from "../questions/questions.runner.js";
import { SIZES, type Size } from "./todos.file.js";

// `todo` BR-02: one scale for Haiku and the person, so that a badge reads the same whoever set it.

export const ESTIMATE_MODEL = "haiku";
export const ESTIMATE_TIMEOUT_MS = 60_000;

// `todo` BR-02: the sizes are measured on landed tickets; the quota shares follow the size (`estimateOf`), never asked.
export function estimatePromptOf(title: string, description: string | null): string {
  return [
    "Estimate the effort of this to-do item of a software project, done by Claude Code agents on a Claude subscription.",
    "Size by the agents' working time, not a developer's: S under 15 minutes, M 15 to 30 minutes, L 30 minutes to an hour, XL over an hour.",
    "Past items, as a base rate: about 30 % were S, 55 % M, 12 % L, 2 % XL; half took under 20 minutes.",
    "",
    `Title: ${title}`,
    ...(description === null ? [] : ["Description:", description]),
  ].join("\n");
}

const estimateSchema = z.object({ size: z.enum(SIZES) });
export const ESTIMATE_JSON_SCHEMA = jsonSchemaOf(estimateSchema);

// BR-02: anything but one object on the scale reads as no size.
export function parseEstimate(output: unknown): Size | null {
  const parsed = estimateSchema.safeParse(output);
  return parsed.success ? parsed.data.size : null;
}
