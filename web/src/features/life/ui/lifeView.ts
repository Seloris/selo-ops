import type { components } from "../../../api/schema.d.ts";
import { formatAge } from "../../../shared/lib/formatAge.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";

// LifeOS' pure rules of the page: due groups, labels, filings, counts, `[[…]]` links. No React.

export type Life = components["schemas"]["Life"];
export type LifeArea = components["schemas"]["LifeArea"];
export type LifeProject = components["schemas"]["LifeProject"];
export type LifeTodo = components["schemas"]["LifeTodo"];
export type Favourite = components["schemas"]["Favourite"];
export type Filing = components["schemas"]["LifeFiling"];
export type Vault = components["schemas"]["Vault"];
export type NoteSummary = components["schemas"]["NoteSummary"];
export type Note = components["schemas"]["Note"];
export type Repeat = LifeTodo["repeat"];
export type AreaColor = LifeArea["color"];

export const REPEATS: Repeat[] = ["none", "daily", "weekly", "monthly"];
export const AREA_COLORS: AreaColor[] = ["id-1", "id-2", "id-3", "id-4"];
export const colorVar = (color: AreaColor) => `var(--${color})`;

// Days are `YYYY-MM-DD` of the machine's local calendar, read against the API's `today` (`life` BR-02).
const toDate = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y ?? 0, (m ?? 1) - 1, d ?? 1);
};
const toDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export function addDays(day: string, count: number): string {
  const date = toDate(day);
  date.setDate(date.getDate() + count);
  return toDay(date);
}

// `life-todo` FR-01: « Cette semaine » runs to Sunday, today included when today is a Sunday.
export const weekEnd = (today: string) => addDays(today, (7 - toDate(today).getDay()) % 7);

export type DueGroup = "late" | "today" | "week" | "later" | "none";
const DUE_GROUPS: DueGroup[] = ["late", "today", "week", "later", "none"];

export function dueGroupOf(dueDate: string | null, today: string): DueGroup {
  if (dueDate === null) return "none";
  if (dueDate < today) return "late";
  if (dueDate === today) return "today";
  return dueDate <= weekEnd(today) ? "week" : "later";
}

// `life-todo` FR-01: the open to-dos by due date, each group by its day, empty groups left out.
export function dueGroups(todos: LifeTodo[], today: string): { group: DueGroup; todos: LifeTodo[] }[] {
  const sorted = [...todos].sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? "") || a.id - b.id);
  return DUE_GROUPS.map((group) => ({ group, todos: sorted.filter((todo) => dueGroupOf(todo.dueDate, today) === group) })).filter((g) => g.todos.length > 0);
}

// `life` FR-01: « aujourd'hui », « demain », else « lun. 14 déc. ».
export function dueDayLabel(day: string, today: string): string {
  if (day === today) return t("life.due.today");
  if (day === addDays(today, 1)) return t("life.due.tomorrow");
  return new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short" }).format(toDate(day));
}

// A project's due date with its year: « 15 janv. 2027 ».
export const longDay = (day: string) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" }).format(toDate(day));

export const isOpen = (todo: LifeTodo) => todo.doneOn === null;

// What a filing names and links to: its Area's colour, « Area » or « Area › Projet ».
export function filingOf(filing: Filing, life: Pick<Life, "areas" | "projects">): { label: string; name: string; color: AreaColor; to: string } | null {
  if (filing === null) return null;
  if (filing.kind === "area") {
    const area = life.areas.find((a) => a.id === filing.id);
    return area ? { label: area.name, name: area.name, color: area.color, to: `/life/areas/${area.id}` } : null;
  }
  const project = life.projects.find((p) => p.id === filing.id);
  const area = project && life.areas.find((a) => a.id === project.areaId);
  return project && area ? { label: `${area.name} › ${project.name}`, name: project.name, color: area.color, to: `/life/projects/${project.id}` } : null;
}

export const sameFiling = (a: Filing, b: Filing) => (a === null ? b === null : b !== null && a.kind === b.kind && a.id === b.id);

// A filing as one select's value: "", "area:{id}", "project:{id}".
export const filingKey = (filing: Filing) => (filing === null ? "" : `${filing.kind}:${filing.id}`);
export function filingFromKey(key: string): Filing {
  const [kind, id] = key.split(":");
  return (kind === "area" || kind === "project") && Number(id) > 0 ? { kind, id: Number(id) } : null;
}

// `life` FR-02: « Sans rangement », then each Area followed by its projects as « Area › Projet ».
export function filingOptions(life: Pick<Life, "areas" | "projects">): { value: string; label: string }[] {
  return [
    { value: "", label: t("life.filing.none") },
    ...life.areas.flatMap((area) => [
      { value: `area:${area.id}`, label: area.name },
      ...life.projects.filter((p) => p.areaId === area.id).map((p) => ({ value: `project:${p.id}`, label: `${area.name} › ${p.name}` })),
    ]),
  ];
}

// `app` FR-39: an Area's open to-dos, its projects' included.
export function areaOpenCount(areaId: number, life: Pick<Life, "projects" | "todos">): number {
  const projects = new Set(life.projects.filter((p) => p.areaId === areaId).map((p) => p.id));
  return life.todos.filter((todo) => isOpen(todo) && todo.filing !== null && (todo.filing.kind === "area" ? todo.filing.id === areaId : projects.has(todo.filing.id))).length;
}

export const filedOpen = (filing: Filing, todos: LifeTodo[]) => todos.filter((todo) => isOpen(todo) && sameFiling(todo.filing, filing));

// `life-today` FR-01: « En retard », « Aujourd'hui », « Faites » (checked today), and « {faites} sur {total} ».
export function todayLists(todos: LifeTodo[], today: string) {
  const late = todos.filter((todo) => isOpen(todo) && todo.dueDate !== null && todo.dueDate < today);
  const due = todos.filter((todo) => isOpen(todo) && todo.dueDate === today);
  const done = todos.filter((todo) => todo.doneOn === today);
  return { late, due, done, total: late.length + due.length + done.length };
}

// `life-todo` FR-01: one group per Area or project that holds open to-dos, in the side column's order, « Sans rangement » last.
export function filingGroups(todos: LifeTodo[], life: Pick<Life, "areas" | "projects">): { filing: Filing; label: string; todos: LifeTodo[] }[] {
  const open = todos.filter(isOpen);
  const filings: Filing[] = [
    ...life.areas.flatMap((area): Filing[] => [{ kind: "area", id: area.id }, ...life.projects.filter((p) => p.areaId === area.id).map((p): Filing => ({ kind: "project", id: p.id }))]),
    null,
  ];
  return filings
    .map((filing) => ({ filing, label: filingOf(filing, life)?.label ?? t("life.filing.none"), todos: open.filter((todo) => sameFiling(todo.filing, filing)) }))
    .filter((g) => g.todos.length > 0);
}

const units = () => ({ s: t("app.age.s"), min: t("app.age.min"), h: t("app.age.h"), d: t("app.age.d") });
export const ageOf = (iso: string, now: number) => formatAge(now - Date.parse(iso), units());

// `life` BR-07: `[[Titre]]`, `[[Titre#section]]` and `[[Titre|texte]]`, as Markdown links `#wiki:{titre}` (the section left
// out, as the API reads it) the note's renderer turns into its own.
const WIKI = /\[\[([^[\]|#\n]+)(?:#[^[\]|\n]*)?(?:\|([^[\]\n]+))?\]\]/g;
const WIKI_PREFIX = "#wiki:";
const wikiLink = (_all: string, title: string, label: string | undefined) =>
  `[${(label ?? title).trim().replace(/([\\[\]])/g, "\\$1")}](${WIKI_PREFIX}${encodeURIComponent(title.trim()).replace(/\(/g, "%28").replace(/\)/g, "%29")})`;
// Code (a fenced block, an inline span) keeps its `[[…]]` as written.
const CODE = /(^```[\s\S]*?(?:^```|$(?![\s\S]))|`[^`\n]*`)/m;
export const withWikiLinks = (text: string) =>
  text
    .split(CODE)
    .map((part, i) => (i % 2 === 1 ? part : part.replace(WIKI, wikiLink)))
    .join("");
export function wikiTitleOf(href: string): string | null {
  if (!href.startsWith(WIKI_PREFIX)) return null;
  try {
    return decodeURIComponent(href.slice(WIKI_PREFIX.length));
  } catch {
    return null;
  }
}

// `life-note` FR-01: the box `- [ ]` of that line (1-based) checked, or unchecked.
export function toggleTask(text: string, line: number): string {
  const lines = text.split("\n");
  const current = lines[line - 1];
  if (current === undefined) return text;
  lines[line - 1] = current.replace(/^(\s*[-*+]\s+)\[( |x|X)\]/, (_all, head: string, mark: string) => `${head}[${mark === " " ? "x" : " "}]`);
  return lines.join("\n");
}

// The note's title for each path in the vault, matched case ignored (`life` BR-07).
export const noteByTitle = (notes: NoteSummary[], title: string) => notes.find((n) => n.title.toLocaleLowerCase() === title.toLocaleLowerCase()) ?? null;

// A refused write in the page's own words (`life` BR-01, BR-04, BR-05, BR-08), by its code; else the API's message.
const REFUSALS = new Set([
  "name_taken",
  "invalid_name",
  "folder_exists",
  "folder_busy",
  "area_has_projects",
  "title_taken",
  "invalid_title",
  "note_changed",
  "vault_missing",
  "vault_not_git",
  "vault_no_origin",
  "vault_not_set",
]);
export function refusalText(code: string | null, message: string): string {
  if (code !== null && REFUSALS.has(code)) return t(`life.refusal.${code}` as MessageKey);
  return message === "" ? t("life.refusal.unknown") : t("life.refusal.other", { error: message });
}

// The address of a note's page: its vault path, encoded as one segment.
export const notePath = (path: string) => `/life/notes/${encodeURIComponent(path)}`;
