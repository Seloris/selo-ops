import { z } from "zod";
import { SIZES, type Size } from "./todos.file.js";

// `todo` BR-02: one scale for Haiku and the person, so that a badge reads the same whoever set it.

export const ESTIMATE_MODEL = "haiku";
export const ESTIMATE_TIMEOUT_MS = 60_000;

export function estimatePromptOf(title: string, description: string | null): string {
  return [
    "Estimate the effort of this to-do item of a software project, done by a developer through Claude Code on a Claude subscription.",
    'Answer with one JSON object and nothing else: {"size": "S" | "M" | "L" | "XL", "weekly": number, "fiveHour": number}.',
    "Sizes: S under an hour, M a few hours, L about a day, XL several days.",
    "weekly: the percentage of the subscription's weekly usage limit the work would use, above 0 and at most 100.",
    "fiveHour: the percentage of the subscription's 5-hour usage limit it would use, above 0 and at most 1000 (above 100 when it spans several 5-hour windows).",
    "As a guide: S about 1 % weekly and 10 % 5-hour, M about 3 % and 30 %, L about 10 % and 100 %, XL 20 % or more and 200 % or more.",
    "",
    `Title: ${title}`,
    ...(description === null ? [] : ["Description:", description]),
  ].join("\n");
}

// One decimal at least 0.1, so that the file and the badge stay short and a share never reads 0.
const share = (max: number) =>
  z
    .number()
    .positive()
    .max(max)
    .transform((value) => Math.max(0.1, Math.round(value * 10) / 10));

const estimateSchema = z.object({ size: z.enum(SIZES), weekly: share(100), fiveHour: share(1000) });

// BR-02: anything but one object on the scale reads as no size.
export function parseEstimate(answer: string): { size: Size; weeklyPercent: number; fiveHourPercent: number } | null {
  const json = /\{[\s\S]*\}/.exec(answer)?.[0];
  if (json === undefined) return null;
  try {
    const parsed = estimateSchema.safeParse(JSON.parse(json));
    return parsed.success ? { size: parsed.data.size, weeklyPercent: parsed.data.weekly, fiveHourPercent: parsed.data.fiveHour } : null;
  } catch {
    return null;
  }
}
