import type { components } from "../../../api/schema.d.ts";
import { t } from "../../../shared/lib/i18n/index.ts";

export type TodoItem = components["schemas"]["TodoItem"];
export type TodoSize = NonNullable<TodoItem["size"]>;
export const SIZES: TodoSize[] = ["S", "M", "L", "XL"];
export const TITLE_MAX = 200;
export const DESCRIPTION_MAX = 4000;

const percent = (value: number) => String(value).replace(".", ",");

// `workbench` FR-60: how strong a tint is, from light to strong effort; `none`: no size yet.
export type EffortTint = "none" | "s" | "m" | "l" | "xl";
export interface SizePart {
  text: string;
  // Null: plain text, no tint.
  tint: EffortTint | null;
}

export const sizeTint = (size: TodoSize) => size.toLowerCase() as Lowercase<TodoSize>;

// `workbench` FR-60: the shares from which a quota share reads medium, then heavy, in %.
const WEEKLY_TINTS = { medium: 1, heavy: 2 };
const FIVE_HOUR_TINTS = { medium: 30, heavy: 100 };
const shareTint = (value: number, { medium, heavy }: { medium: number; heavy: number }): EffortTint => (value >= heavy ? "l" : value >= medium ? "m" : "s");

// `workbench` FR-60, `todo` BR-02, BR-03: a size shown first, even one chosen while its estimate still runs; its quota
// shares, else a duration written before them, else the size alone.
export function sizeParts(item: Pick<TodoItem, "size" | "weeklyPercent" | "fiveHourPercent" | "duration" | "isEstimating">): SizePart[] {
  if (item.size === null) return [{ text: t(item.isEstimating ? "workbench.todo.estimating" : "workbench.todo.noSize"), tint: "none" }];
  const size = { text: item.size, tint: sizeTint(item.size) };
  if (item.weeklyPercent !== null && item.fiveHourPercent !== null)
    return [
      size,
      { text: t("workbench.todo.weeklyShare", { percent: percent(item.weeklyPercent) }), tint: shareTint(item.weeklyPercent, WEEKLY_TINTS) },
      { text: t("workbench.todo.fiveHourShare", { percent: percent(item.fiveHourPercent) }), tint: shareTint(item.fiveHourPercent, FIVE_HOUR_TINTS) },
    ];
  return item.duration === null ? [size] : [size, { text: item.duration, tint: null }];
}

// `workbench` FR-22: launched once (`todo` BR-04), else blocked while the project has no dev agent.
export const launchBlock = (item: Pick<TodoItem, "launchedOn">, devAgentId: string | null | undefined, project: string): string | null =>
  item.launchedOn !== null ? t("workbench.todo.alreadyLaunched", { date: item.launchedOn }) : devAgentId === null ? t("workbench.todo.noDevAgent", { project }) : null;

// `workbench` FR-20: a title required, 200 characters at most; a description 4000 at most.
export function todoCheck({ title, description }: { title: string; description: string }) {
  const titleError = title.trim() === "" ? t("workbench.todo.titleRequired") : title.trim().length > TITLE_MAX ? t("workbench.todo.tooLong", { max: TITLE_MAX }) : null;
  const descriptionError = description.trim().length > DESCRIPTION_MAX ? t("workbench.todo.tooLong", { max: DESCRIPTION_MAX }) : null;
  return { title: titleError, description: descriptionError, isValid: titleError === null && descriptionError === null };
}
