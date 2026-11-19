import { z } from "zod";
import { SIZES, type Size } from "./todos.file.js";

// `todo` BR-02, BR-03: one scale for Haiku and the person, so that a badge reads the same whoever set it.

export const ESTIMATE_MODEL = "haiku";
export const ESTIMATE_TIMEOUT_MS = 60_000;

// BR-03: a chosen size shows its range as its duration.
export const SIZE_RANGES: Record<Size, string> = { S: "< 1 h", M: "1–4 h", L: "~1 j", XL: "2–5 j" };

export function estimatePromptOf(title: string, description: string | null): string {
  return [
    "Estimate the effort of this to-do item of a software project, for a developer working with Claude Code.",
    'Answer with one JSON object and nothing else: {"size": "S" | "M" | "L" | "XL", "duration": "..."}.',
    "Sizes: S under an hour, M a few hours, L about a day, XL several days.",
    'duration: an indicative duration within the size\'s range, short, in French notation, such as "30 min", "3 h", "1 j" or "4 j".',
    "",
    `Title: ${title}`,
    ...(description === null ? [] : ["Description:", description]),
  ].join("\n");
}

const estimateSchema = z.object({
  size: z.enum(SIZES),
  duration: z
    .string()
    .trim()
    .min(1)
    .max(20)
    .regex(/^[^\r\n·]*$/),
});

// BR-02: the hours each size covers (a day of 8 h), so that an estimated duration stays within its size.
const SIZE_HOURS: Record<Size, [number, number]> = { S: [0, 1], M: [1, 4], L: [4, 16], XL: [16, 40] };
const UNIT_HOURS: Record<string, number> = { min: 1 / 60, h: 1, j: 8 };

function isWithinSize(size: Size, duration: string): boolean {
  const match = /^(\d+(?:[.,]\d+)?)\s*(min|h|j)$/.exec(duration);
  if (match === null) return false;
  const hours = Number((match[1] ?? "").replace(",", ".")) * (UNIT_HOURS[match[2] ?? ""] ?? Number.NaN);
  const [low, high] = SIZE_HOURS[size];
  return hours >= low && hours <= high;
}

// BR-02: anything but one object on the scale reads as no size; a duration off its size's range takes the range.
export function parseEstimate(answer: string): { size: Size; duration: string } | null {
  const json = /\{[\s\S]*\}/.exec(answer)?.[0];
  if (json === undefined) return null;
  try {
    const parsed = estimateSchema.safeParse(JSON.parse(json));
    if (!parsed.success) return null;
    const { size, duration } = parsed.data;
    return { size, duration: isWithinSize(size, duration) ? duration : SIZE_RANGES[size] };
  } catch {
    return null;
  }
}
