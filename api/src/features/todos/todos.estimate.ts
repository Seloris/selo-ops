import { z } from "zod";
import { SIZES, type Size } from "./todos.file.js";

// `todo` BR-02: one scale for Haiku and the person, so that a badge reads the same whoever set it.

export const ESTIMATE_MODEL = "haiku";
export const ESTIMATE_TIMEOUT_MS = 60_000;

// `todo` BR-02: the sizes are measured on landed tickets, the weekly shares approximated from one quota reading, the 5-hour ones only a guide.
export function estimatePromptOf(title: string, description: string | null): string {
  return [
    "Estimate the effort of this to-do item of a software project, done by Claude Code agents on a Claude subscription.",
    'Answer with one JSON object and nothing else: {"size": "S" | "M" | "L" | "XL", "weekly": number, "fiveHour": number}.',
    "Size by the agents' working time, not a developer's: S under 15 minutes, M 15 to 30 minutes, L 30 minutes to an hour, XL over an hour.",
    "Past items, as a base rate: about 30 % were S, 55 % M, 12 % L, 2 % XL; half took under 20 minutes.",
    "weekly: the percentage of the subscription's weekly usage limit the work would use, above 0 and at most 100.",
    "fiveHour: the percentage of the subscription's 5-hour usage limit it would use, above 0 and at most 1000 (above 100 when it spans several 5-hour windows).",
    "As a guide: S about 0.4 % weekly and 10 % 5-hour, M about 0.7 % and 30 %, L about 1.3 % and 100 %, XL 2 % or more and 200 % or more.",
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
