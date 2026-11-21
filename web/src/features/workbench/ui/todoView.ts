import type { components } from "../../../api/schema.d.ts";
import { t } from "../../../shared/lib/i18n/index.ts";

export type TodoItem = components["schemas"]["TodoItem"];
export type TodoSize = NonNullable<TodoItem["size"]>;
export const SIZES: TodoSize[] = ["S", "M", "L", "XL"];
export const TITLE_MAX = 200;
export const DESCRIPTION_MAX = 4000;

// `workbench` FR-19, `todo` BR-02, BR-03: a size shown first, even one chosen while its estimate still runs.
export const sizeBadge = (item: Pick<TodoItem, "size" | "duration" | "isEstimating">) =>
  item.size !== null ? `${item.size} · ${item.duration ?? ""}` : t(item.isEstimating ? "workbench.todo.estimating" : "workbench.todo.noSize");

// `workbench` FR-22: launched once (`todo` BR-04), else blocked while the project has no dev agent.
export const launchBlock = (item: Pick<TodoItem, "launchedOn">, devAgentId: string | null | undefined, project: string): string | null =>
  item.launchedOn !== null ? t("workbench.todo.alreadyLaunched", { date: item.launchedOn }) : devAgentId === null ? t("workbench.todo.noDevAgent", { project }) : null;

// `workbench` FR-20: a title required, 200 characters at most; a description 4000 at most.
export function todoCheck({ title, description }: { title: string; description: string }) {
  const titleError = title.trim() === "" ? t("workbench.todo.titleRequired") : title.trim().length > TITLE_MAX ? t("workbench.todo.tooLong", { max: TITLE_MAX }) : null;
  const descriptionError = description.trim().length > DESCRIPTION_MAX ? t("workbench.todo.tooLong", { max: DESCRIPTION_MAX }) : null;
  return { title: titleError, description: descriptionError, isValid: titleError === null && descriptionError === null };
}
