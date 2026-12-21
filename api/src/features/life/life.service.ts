import { BusinessRuleError, ConflictError, NotFoundError } from "../../shared/errors.js";
import type { Clock } from "../../shared/clock.js";
import { dayOfMonth, dueStateOf, localDayOf, momentOf, nextOccurrence } from "./life.dates.js";
import type { LifeRepository } from "./life.repository.js";
import type { AreaBody, Favourite, FavouriteBody, Filing, LifeArea, LifeProject, LifeTodo, ProjectBody, TodoBody } from "./life.schema.js";
import type { LifeFavouriteRow, LifeProjectRow, LifeTodoRow } from "./life.table.js";
import type { VaultService } from "./life.vault.js";

// `life` BR-03: a reminder raised, through the push service (devices, the centre).
export type Remind = (reminder: { todoId: number; title: string; label: string | null }) => Promise<void>;

const filingOfRow = (row: { areaId: number | null; projectId: number | null }): Filing =>
  row.projectId !== null ? { kind: "project", id: row.projectId } : row.areaId !== null ? { kind: "area", id: row.areaId } : null;
const columnsOf = (filing: Filing) => ({ areaId: filing?.kind === "area" ? filing.id : null, projectId: filing?.kind === "project" ? filing.id : null });
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const toProject = ({ id, areaId, name, description, dueDate, scratchpad }: LifeProjectRow): LifeProject => ({ id, areaId, name, description, dueDate, scratchpad });
const toFavourite = (row: LifeFavouriteRow): Favourite => ({ id: row.id, label: row.label, url: row.url, filing: filingOfRow(row) });
const toTodo = (row: LifeTodoRow, today: string): LifeTodo => ({
  id: row.id,
  title: row.title,
  filing: filingOfRow(row),
  dueDate: row.dueDate,
  reminderTime: row.reminderTime,
  repeat: row.repeat,
  doneOn: row.doneOn,
  dueState: dueStateOf(row.dueDate, row.doneOn, today),
});

export function createLifeService({ life, vault, remind, clock }: { life: LifeRepository; vault: VaultService; remind: Remind; clock: Clock }) {
  const today = () => localDayOf(clock.now());

  const areaOr404 = async (id: number) => {
    const area = await life.area(id);
    if (area === null) throw new NotFoundError("Area", id);
    return area;
  };
  const projectOr404 = async (id: number) => {
    const project = await life.project(id);
    if (project === null) throw new NotFoundError("Project", id);
    return project;
  };
  const assertFiling = async (filing: Filing) => {
    if (filing?.kind === "area") await areaOr404(filing.id);
    if (filing?.kind === "project") await projectOr404(filing.id);
  };
  // `life` BR-01, BR-04: a name that is a valid folder name, unique among its siblings, case ignored.
  const assertName = (name: string, siblings: { id: number; name: string }[], ownId: number | null) => {
    if (!vault.isValidName(name)) throw new BusinessRuleError("invalid_name", `${name} cannot be a folder name`);
    if (siblings.some((s) => s.id !== ownId && same(s.name, name))) throw new ConflictError("name_taken", `${name} is already taken`);
  };

  // `life` BR-02: a reminder or a repetition with no due date takes today; a monthly one keeps its day of the month.
  const todoColumns = (body: TodoBody) => {
    const dueDate = body.dueDate ?? (body.reminderTime !== null || body.repeat !== "none" ? today() : null);
    return { title: body.title, ...columnsOf(body.filing), dueDate, reminderTime: body.reminderTime, repeat: body.repeat, anchorDay: body.repeat === "monthly" && dueDate !== null ? dayOfMonth(dueDate) : null };
  };

  return {
    async read() {
      const day = today();
      const [areas, projects, todos, favourites, notes, vaultState] = await Promise.all([life.areas(), life.projects(), life.todos(), life.favourites(), vault.count(), vault.state()]);
      const shown = todos.map((t) => toTodo(t, day));
      return {
        today: day,
        areas: areas.map(({ id, name, color }): LifeArea => ({ id, name, color })),
        projects: projects.map(toProject),
        todos: shown,
        favourites: favourites.map(toFavourite),
        counts: { dueOrLate: shown.filter((t) => t.dueState !== null).length, open: shown.filter((t) => t.doneOn === null).length, notes },
        vault: vaultState,
      };
    },

    async addArea({ name, color }: AreaBody): Promise<LifeArea> {
      assertName(name, await life.areas(), null);
      const row = await life.addArea({ name, color, createdAt: clock.now() });
      return { id: row.id, name: row.name, color: row.color };
    },
    async updateArea(id: number, { name, color }: AreaBody): Promise<LifeArea> {
      const area = await areaOr404(id);
      assertName(name, await life.areas(), id);
      if (name !== area.name) await vault.moveFolder([area.name], [name]);
      const row = await life.updateArea(id, { name, color });
      return { id: row.id, name: row.name, color: row.color };
    },
    // `life` BR-01: never while it holds a project; its notes go to the vault's root first.
    async removeArea(id: number): Promise<void> {
      const area = await areaOr404(id);
      if ((await life.projects()).some((p) => p.areaId === id)) throw new ConflictError("area_has_projects", `${area.name} still holds projects`);
      await vault.releaseFolder([area.name]);
      await life.removeArea(id);
    },

    async addProject(body: ProjectBody): Promise<LifeProject> {
      await areaOr404(body.areaId);
      assertName(body.name, (await life.projects()).filter((p) => p.areaId === body.areaId), null);
      return toProject(await life.addProject({ ...body, createdAt: clock.now() }));
    },
    async updateProject(id: number, body: ProjectBody): Promise<LifeProject> {
      const project = await projectOr404(id);
      const [from, to] = await Promise.all([areaOr404(project.areaId), areaOr404(body.areaId)]);
      assertName(body.name, (await life.projects()).filter((p) => p.areaId === body.areaId), id);
      if (body.name !== project.name || to.id !== from.id) await vault.moveFolder([from.name, project.name], [to.name, body.name]);
      return toProject(await life.updateProject(id, body));
    },
    async removeProject(id: number): Promise<void> {
      const project = await projectOr404(id);
      const area = await areaOr404(project.areaId);
      await vault.releaseFolder([area.name, project.name]);
      await life.removeProject(id);
    },
    async saveScratchpad(id: number, text: string): Promise<LifeProject> {
      await projectOr404(id);
      return toProject(await life.updateProject(id, { scratchpad: text }));
    },

    async addTodo(body: TodoBody): Promise<LifeTodo> {
      await assertFiling(body.filing);
      return toTodo(await life.addTodo({ ...todoColumns(body), doneOn: null, remindedFor: null, createdAt: clock.now() }), today());
    },
    async updateTodo(id: number, body: TodoBody): Promise<LifeTodo> {
      const todo = await life.todo(id);
      if (todo === null) throw new NotFoundError("To-do", id);
      await assertFiling(body.filing);
      const columns = todoColumns(body);
      // A monthly one moved to a shorter month's last day keeps its day while its date and repetition stay.
      const isSameSeries = todo.repeat === "monthly" && columns.repeat === "monthly" && todo.dueDate === columns.dueDate;
      return toTodo(await life.updateTodo(id, isSameSeries ? { ...columns, anchorDay: todo.anchorDay } : columns), today());
    },
    // `life` BR-02: a repeated one checked moves to its next occurrence and stays open.
    // A repeated one already moved past the due date the person saw (a second click) stays as it is.
    async check(id: number, isDone: boolean, fromDueDate?: string | null): Promise<LifeTodo> {
      const todo = await life.todo(id);
      if (todo === null) throw new NotFoundError("To-do", id);
      const day = today();
      if (isDone && todo.repeat !== "none" && fromDueDate !== undefined && fromDueDate !== todo.dueDate) return toTodo(todo, day);
      const patch =
        isDone && todo.repeat !== "none" && todo.dueDate !== null
          ? { dueDate: nextOccurrence(todo.dueDate, todo.repeat, day, todo.anchorDay ?? dayOfMonth(todo.dueDate)), doneOn: null }
          : { doneOn: isDone ? (todo.doneOn ?? day) : null };
      return toTodo(await life.updateTodo(id, patch), day);
    },
    async removeTodo(id: number): Promise<void> {
      if ((await life.todo(id)) === null) throw new NotFoundError("To-do", id);
      await life.removeTodo(id);
    },
    clearDone: () => life.removeDoneTodos(),

    async addFavourite({ label, url, filing }: FavouriteBody): Promise<Favourite> {
      await assertFiling(filing);
      return toFavourite(await life.addFavourite({ label, url, ...columnsOf(filing), createdAt: clock.now() }));
    },
    async updateFavourite(id: number, { label, url, filing }: FavouriteBody): Promise<Favourite> {
      await assertFiling(filing);
      const row = await life.updateFavourite(id, { label, url, ...columnsOf(filing) });
      if (row === null) throw new NotFoundError("Favourite", id);
      return toFavourite(row);
    },
    async removeFavourite(id: number): Promise<void> {
      if (!(await life.removeFavourite(id))) throw new NotFoundError("Favourite", id);
    },

    // `life` BR-03: each open to-do whose moment came raises once per occurrence (`remindedFor`), one missed while the API
    // was stopped at the next tick; a changed date or time is another occurrence.
    async remindersTick(): Promise<void> {
      const now = clock.now();
      const due = (await life.todos()).filter((t) => t.doneOn === null && t.dueDate !== null && t.reminderTime !== null && t.remindedFor !== `${t.dueDate}T${t.reminderTime}` && momentOf(t.dueDate, t.reminderTime) <= now);
      if (due.length === 0) return;
      const [areas, projects] = await Promise.all([life.areas(), life.projects()]);
      for (const t of due) {
        const label = t.projectId !== null ? (projects.find((p) => p.id === t.projectId)?.name ?? null) : t.areaId !== null ? (areas.find((a) => a.id === t.areaId)?.name ?? null) : null;
        try {
          await remind({ todoId: t.id, title: t.title, label });
        } catch (error) {
          // Not marked as raised: the next tick tries again, so that a reminder is never lost.
          console.error("reminder not raised:", error instanceof Error ? error.message : error);
          continue;
        }
        await life.updateTodo(t.id, { remindedFor: `${String(t.dueDate)}T${String(t.reminderTime)}` });
      }
    },
  };
}

export type LifeService = ReturnType<typeof createLifeService>;
