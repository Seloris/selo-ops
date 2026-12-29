import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { seloPath } from "../projects/projects.home.js";
import { AppError } from "../../shared/errors.js";

// `todo` BR-01: a project's to-do list, `.planning/todo.md` of its base checkout, read and written by Selo Ops, never
// committed. One item per `## {title}` section holding an `- Id:` line; any other text (the intro, a section written by
// hand without an id) is kept byte for byte, and only the sections of the items changed are written again.

export const TODO_FILE = ".planning/todo.md";
export const SIZES = ["S", "M", "L", "XL"] as const;
export type Size = (typeof SIZES)[number];
// BR-02: each size's share of the weekly and 5-hour quotas, the median use of 121 landed tickets, at the quotas' normal rate.
const SHARES: Record<Size, { weeklyPercent: number; fiveHourPercent: number }> = {
  S: { weeklyPercent: 0.6, fiveHourPercent: 4 },
  M: { weeklyPercent: 0.9, fiveHourPercent: 6 },
  L: { weeklyPercent: 1.3, fiveHourPercent: 10 },
  XL: { weeklyPercent: 4, fiveHourPercent: 30 },
};
export const TODO_ID = /^[a-z0-9]{1,32}$/;

export interface TodoItem {
  id: string;
  title: string;
  description: string | null;
  size: Size | null;
  // BR-02: the shares of the plan's weekly and 5-hour quotas the item would take, always its size's.
  weeklyPercent: number | null;
  fiveHourPercent: number | null;
  // A duration written before the quota shares, shown as it is, never rewritten.
  duration: string | null;
  isSizeChosen: boolean;
  launchedOn: string | null;
}

// BR-02, BR-03: a size with its shares, never those written in a file; a duration written before them stays in their place.
export function estimateOf(size: Size | null, duration: string | null, isSizeChosen: boolean): Pick<TodoItem, "size" | "weeklyPercent" | "fiveHourPercent" | "duration" | "isSizeChosen"> {
  return { size, ...(size === null || duration !== null ? { weeklyPercent: null, fiveHourPercent: null } : SHARES[size]), duration, isSizeChosen };
}

interface Section {
  raw: string;
  item: TodoItem | null;
}

export interface TodoDoc {
  intro: string;
  sections: Section[];
  eol: string;
}

const INTRO = [
  "# To-do",
  "",
  "The project's to-do list, read and written by Selo Ops, which never commits it. One item per section:",
  "a `## {title}` heading, then `- Id: {id}`, `- Size: {S|M|L|XL} · {w}% week, {f}% 5h · {estimated|chosen}`",
  "(the shares of the weekly and 5-hour quotas, read from the size whatever is written; `- Size: {S|M|L|XL} · chosen` without them) and",
  "`- Launched: {YYYY-MM-DD}` lines, then a blank line and the description.",
  "",
  "",
].join("\n");

const HEADING = /^##[ \t]+(.*?)\s*$/;
const META = /^-[ \t]+(Id|Size|Launched):[ \t]*(.*?)\s*$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const WRITTEN_SHARES = /^\d+(?:\.\d+)?% week, \d+(?:\.\d+)?% 5h$/;
// A description line that would read as a section heading carries one more backslash in the file.
const escapeLine = (line: string) => (/^\\*##[ \t]/.test(line) ? `\\${line}` : line);
const unescapeLine = (line: string) => (/^\\+##[ \t]/.test(line) ? line.slice(1) : line);
const isSize = (value: string | undefined): value is Size => SIZES.some((s) => s === value);

function parseSection(raw: string): TodoItem | null {
  const lines = raw.split(/\r?\n/);
  const title = HEADING.exec(lines[0] ?? "")?.[1];
  if (title === undefined || title === "") return null;
  let i = 1;
  while (i < lines.length && lines[i]?.trim() === "") i += 1;
  const meta = new Map<string, string>();
  for (; i < lines.length; i += 1) {
    const m = META.exec(lines[i] ?? "");
    if (m?.[1] === undefined || m[2] === undefined) break;
    meta.set(m[1], m[2]);
  }
  const id = meta.get("Id");
  if (id === undefined || !TODO_ID.test(id)) return null;
  const parts = (meta.get("Size") ?? "").split(" · ").map((part) => part.trim());
  // `{size} · chosen` has no estimate; `{size} · {middle} · {source}`, its middle the shares, else an old-format duration.
  const [size, middle, source] = parts.length === 2 ? [parts[0], null, parts[1]] : parts;
  const isSized = isSize(size) && (parts.length === 2 ? source === "chosen" : parts.length === 3 && middle !== "" && (source === "estimated" || source === "chosen"));
  const duration = isSized && typeof middle === "string" && !WRITTEN_SHARES.test(middle) ? middle : null;
  const launched = meta.get("Launched");
  const description = lines.slice(i).map(unescapeLine).join("\n").trim();
  return {
    id,
    title,
    description: description === "" ? null : description,
    ...estimateOf(isSized ? size : null, duration, isSized && source === "chosen"),
    launchedOn: launched !== undefined && DAY.test(launched) ? launched : null,
  };
}

function render(item: TodoItem, eol: string): string {
  const lines = [`## ${item.title}`, "", `- Id: ${item.id}`];
  const middle = item.weeklyPercent !== null && item.fiveHourPercent !== null ? `${String(item.weeklyPercent)}% week, ${String(item.fiveHourPercent)}% 5h` : item.duration;
  if (item.size !== null && (middle !== null || item.isSizeChosen)) lines.push(`- Size: ${[item.size, middle, item.isSizeChosen ? "chosen" : "estimated"].filter((p) => p !== null).join(" · ")}`);
  if (item.launchedOn !== null) lines.push(`- Launched: ${item.launchedOn}`);
  if (item.description !== null) lines.push("", ...item.description.split(/\r?\n/).map(escapeLine));
  return [...lines, "", ""].join(eol);
}

export function parseTodos(text: string): TodoDoc {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/(?<=\n)/);
  const starts = lines.flatMap((line, i) => (/^##[ \t]/.test(line) ? [i] : []));
  const first = starts[0] ?? lines.length;
  const sections = starts.map((start, k) => {
    const raw = lines.slice(start, starts[k + 1] ?? lines.length).join("");
    return { raw, item: parseSection(raw) };
  });
  return { intro: lines.slice(0, first).join(""), sections, eol };
}

export const itemsOf = (doc: TodoDoc): TodoItem[] => doc.sections.flatMap((s) => (s.item === null ? [] : [s.item]));

export const textOf = (doc: TodoDoc): string => doc.intro + doc.sections.map((s) => s.raw).join("");

export const withItem = (doc: TodoDoc, item: TodoItem): TodoDoc => ({
  ...doc,
  sections: doc.sections.map((s) => (s.item?.id === item.id ? { raw: render(item, doc.eol), item } : s)),
});

export const withoutItem = (doc: TodoDoc, id: string): TodoDoc => ({ ...doc, sections: doc.sections.filter((s) => s.item?.id !== id) });

export function appended(doc: TodoDoc, item: TodoItem): TodoDoc {
  // A last section written by hand without its final line break would run into the new heading.
  const sections = doc.sections.map((s, i) => (i === doc.sections.length - 1 && !s.raw.endsWith("\n") ? { ...s, raw: `${s.raw}${doc.eol}${doc.eol}` } : s));
  const intro = sections.length === 0 && doc.intro !== "" && !doc.intro.endsWith("\n") ? `${doc.intro}${doc.eol}${doc.eol}` : doc.intro;
  return { ...doc, intro, sections: [...sections, { raw: render(item, doc.eol), item }] };
}

// An absent file is an empty list, created with its intro on the first write.
export function readTodos(root: string): TodoDoc {
  try {
    return parseTodos(readFileSync(seloPath(root, TODO_FILE), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { intro: INTRO, sections: [], eol: "\n" };
    throw new AppError(503, "todos_unreadable", `${TODO_FILE} cannot be read: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// Written whole then renamed: no reader, Selo Ops or an agent, ever sees a half-written file.
export function writeAtomically(file: string, text: string, code: string): void {
  const temp = `${file}.${String(process.pid)}.tmp`;
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(temp, text);
    renameSync(temp, file);
  } catch (error) {
    rmSync(temp, { force: true });
    throw new AppError(500, code, error instanceof Error ? error.message : String(error));
  }
}

export const writeTodos = (root: string, doc: TodoDoc): void => writeAtomically(seloPath(root, TODO_FILE), textOf(doc), "todo_write_failed");
