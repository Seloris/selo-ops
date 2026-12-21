import { eq, sql } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { lifeProjects, lifeTodos } from "../../src/features/life/life.table.js";
import { favouriteSchema, lifeAreaSchema, lifeProjectSchema, lifeSchema, lifeTodoSchema } from "../../src/features/life/life.schema.js";
import { notificationsSchema } from "../../src/features/push/push.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { createTestContext } from "../setup.js";

// The machine's local time: the due states and the reminders read it (`life` BR-02, BR-03).
const local = (y: number, m: number, d: number, h = 9, min = 0) => new Date(y, m - 1, d, h, min).toISOString();

describe("LifeOS routes", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    ctx.clock.set(local(2026, 6, 10));
  });

  const addArea = async (name = "Maison", color = "id-1") => lifeAreaSchema.parse((await request(ctx.app).post("/v1/life/areas").send({ name, color }).expect(201)).body);
  const addProject = async (areaId: number, name = "Travaux salle de bain", dueDate: string | null = null) =>
    lifeProjectSchema.parse((await request(ctx.app).post("/v1/life/projects").send({ areaId, name, description: "Devis, artisans", dueDate }).expect(201)).body);
  const todoBody = (overrides: Record<string, unknown> = {}) => ({ title: "Payer le loyer", filing: null, dueDate: null, reminderTime: null, repeat: "none", ...overrides });
  const addTodo = async (overrides: Record<string, unknown> = {}) => lifeTodoSchema.parse((await request(ctx.app).post("/v1/life/todos").send(todoBody(overrides)).expect(201)).body);
  const read = async () => lifeSchema.parse((await request(ctx.app).get("/v1/life").expect(200)).body);

  describe("Areas and projects", () => {
    it("adds an Area and a project, read back with today and no vault", async () => {
      // Arrange, Act
      const area = await addArea();
      const project = await addProject(area.id, "Travaux salle de bain", "2027-03-01");

      // Assert
      const life = await read();
      expect(life.today).toBe("2026-06-10");
      expect(life.areas).toEqual([{ id: area.id, name: "Maison", color: "id-1" }]);
      expect(life.projects).toEqual([{ id: project.id, areaId: area.id, name: "Travaux salle de bain", description: "Devis, artisans", dueDate: "2027-03-01", scratchpad: "" }]);
      expect(life.vault).toEqual({ path: null, state: "none", syncedAt: null, error: null });
      expect(life.counts.notes).toBeNull();
    });

    it("refuses an Area name already taken, case ignored", async () => {
      await addArea("Santé");
      const res = await request(ctx.app).post("/v1/life/areas").send({ name: "santé", color: "id-2" });
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("name_taken");
    });

    it("refuses a name a Windows folder cannot hold", async () => {
      for (const name of ["Admin/finances", "CON", "Maison.", "Vie: perso", ".cache"]) {
        const res = await request(ctx.app).post("/v1/life/areas").send({ name, color: "id-2" });
        expect([res.status, (res.body as ProblemDetails).code]).toEqual([422, "invalid_name"]);
      }
    });

    it("refuses an unknown colour", async () => {
      await request(ctx.app).post("/v1/life/areas").send({ name: "Maison", color: "red" }).expect(400);
    });

    it("keeps project names unique in their Area only", async () => {
      // Arrange
      const maison = await addArea("Maison");
      const aria = await addArea("Aria");
      await addProject(maison.id, "Jardin");

      // Act
      const taken = await request(ctx.app).post("/v1/life/projects").send({ areaId: maison.id, name: "JARDIN", description: "", dueDate: null });
      await addProject(aria.id, "Jardin");

      // Assert
      expect((taken.body as ProblemDetails).code).toBe("name_taken");
    });

    it("refuses a project in an unknown Area", async () => {
      await request(ctx.app).post("/v1/life/projects").send({ areaId: 999, name: "X", description: "", dueDate: null }).expect(404);
    });

    it("changes an Area's name and colour", async () => {
      const area = await addArea();
      const res = await request(ctx.app).put(`/v1/life/areas/${String(area.id)}`).send({ name: "Logement", color: "id-4" }).expect(200);
      expect(lifeAreaSchema.parse(res.body)).toEqual({ id: area.id, name: "Logement", color: "id-4" });
    });

    it("refuses to delete an Area holding a project", async () => {
      const area = await addArea();
      await addProject(area.id);
      const res = await request(ctx.app).delete(`/v1/life/areas/${String(area.id)}`);
      expect([res.status, (res.body as ProblemDetails).code]).toEqual([409, "area_has_projects"]);
      expect((await read()).areas).toHaveLength(1);
    });

    it("deletes an Area with its to-dos and favourites, leaving the others", async () => {
      // Arrange
      const area = await addArea();
      await addTodo({ filing: { kind: "area", id: area.id } });
      const kept = await addTodo({ title: "Hors Area" });
      await request(ctx.app).post("/v1/life/favourites").send({ label: "Banque", url: "https://example.com", filing: { kind: "area", id: area.id } }).expect(201);

      // Act
      await request(ctx.app).delete(`/v1/life/areas/${String(area.id)}`).expect(204);

      // Assert
      const life = await read();
      expect(life.areas).toEqual([]);
      expect(life.todos.map((t) => t.id)).toEqual([kept.id]);
      expect(life.favourites).toEqual([]);
    });

    it("deletes a project with its to-dos, its Area kept", async () => {
      const area = await addArea();
      const project = await addProject(area.id);
      await addTodo({ filing: { kind: "project", id: project.id } });
      await request(ctx.app).delete(`/v1/life/projects/${String(project.id)}`).expect(204);
      const life = await read();
      expect([life.areas.length, life.projects.length, life.todos.length]).toEqual([1, 0, 0]);
    });

    it("answers 404 for an unknown Area or project", async () => {
      await request(ctx.app).put("/v1/life/areas/999").send({ name: "X", color: "id-1" }).expect(404);
      await request(ctx.app).delete("/v1/life/projects/999").expect(404);
    });
  });

  describe("scratchpad", () => {
    const save = (id: number, text: unknown) => request(ctx.app).put(`/v1/life/projects/${String(id)}/scratchpad`).send({ text });

    it("saves a project's scratchpad, read back as written", async () => {
      // Arrange
      const project = await addProject((await addArea()).id);

      // Act
      const res = await save(project.id, "  Appeler le plombier\n- devis A\n");

      // Assert
      expect(res.status).toBe(200);
      expect(lifeProjectSchema.parse(res.body).scratchpad).toBe("  Appeler le plombier\n- devis A\n");
      expect((await read()).projects[0]?.scratchpad).toBe("  Appeler le plombier\n- devis A\n");
      const [row] = await ctx.db.select().from(lifeProjects).where(eq(lifeProjects.id, project.id));
      expect(row?.scratchpad).toBe("  Appeler le plombier\n- devis A\n");
    });

    it("keeps one scratchpad per project, the last save winning", async () => {
      const area = await addArea();
      const [a, b] = [await addProject(area.id, "A"), await addProject(area.id, "B")];
      await save(a.id, "premier").expect(200);
      await save(a.id, "second").expect(200);
      await save(a.id, "second").expect(200);
      await save(b.id, "autre").expect(200);
      expect((await read()).projects.map((p) => p.scratchpad)).toEqual(["second", "autre"]);
    });

    it("empties a scratchpad", async () => {
      const project = await addProject((await addArea()).id);
      await save(project.id, "texte").expect(200);
      await save(project.id, "").expect(200);
      expect((await read()).projects[0]?.scratchpad).toBe("");
    });

    it("leaves the scratchpad as it is when the project is edited", async () => {
      const area = await addArea();
      const project = await addProject(area.id);
      await save(project.id, "à garder").expect(200);
      await request(ctx.app).put(`/v1/life/projects/${String(project.id)}`).send({ areaId: area.id, name: "Salle de bain", description: "", dueDate: null }).expect(200);
      expect((await read()).projects[0]).toMatchObject({ name: "Salle de bain", scratchpad: "à garder" });
    });

    it("refuses a text over 20 000 characters or missing, and keeps the one saved", async () => {
      const project = await addProject((await addArea()).id);
      await save(project.id, "gardé").expect(200);
      await save(project.id, "x".repeat(20_001)).expect(400);
      await request(ctx.app).put(`/v1/life/projects/${String(project.id)}/scratchpad`).send({}).expect(400);
      await save(project.id, 12).expect(400);
      expect((await read()).projects[0]?.scratchpad).toBe("gardé");
      await save(project.id, "x".repeat(20_000)).expect(200);
    });

    it("answers 404 for an unknown project", async () => {
      await save(999, "x").expect(404);
    });

    it("goes with its project", async () => {
      const project = await addProject((await addArea()).id);
      await save(project.id, "x").expect(200);
      await request(ctx.app).delete(`/v1/life/projects/${String(project.id)}`).expect(204);
      expect(await ctx.db.select().from(lifeProjects)).toEqual([]);
    });
  });

  describe("to-dos", () => {
    it("adds an unfiled to-do with no date, open and neither late nor due", async () => {
      const todo = await addTodo();
      expect(todo).toEqual({ id: todo.id, title: "Payer le loyer", filing: null, dueDate: null, reminderTime: null, repeat: "none", doneOn: null, dueState: null });
    });

    it("refuses a to-do with no title or a day that does not exist", async () => {
      await request(ctx.app).post("/v1/life/todos").send(todoBody({ title: "  " })).expect(400);
      await request(ctx.app).post("/v1/life/todos").send(todoBody({ dueDate: "2026-02-30" })).expect(400);
      await request(ctx.app).post("/v1/life/todos").send(todoBody({ reminderTime: "25:00" })).expect(400);
    });

    it("refuses a filing that does not exist", async () => {
      await request(ctx.app).post("/v1/life/todos").send(todoBody({ filing: { kind: "project", id: 42 } })).expect(404);
    });

    it("gives today to a reminder or a repetition set with no due date", async () => {
      expect((await addTodo({ reminderTime: "16:00" })).dueDate).toBe("2026-06-10");
      expect((await addTodo({ repeat: "weekly" })).dueDate).toBe("2026-06-10");
    });

    it("reads late before today and due today on it, and counts them", async () => {
      // Arrange
      await addTodo({ title: "Late", dueDate: "2026-06-09" });
      await addTodo({ title: "Today", dueDate: "2026-06-10" });
      await addTodo({ title: "Later", dueDate: "2026-06-20" });
      const done = await addTodo({ title: "Done late", dueDate: "2026-06-01" });
      await request(ctx.app).post(`/v1/life/todos/${String(done.id)}/check`).send({ isDone: true }).expect(200);

      // Act
      const life = await read();

      // Assert
      expect(life.todos.map((t) => [t.title, t.dueState])).toEqual([["Late", "late"], ["Today", "today"], ["Later", null], ["Done late", null]]);
      expect(life.counts).toEqual({ dueOrLate: 2, open: 3, notes: null });
    });

    it("checks a to-do on today's day and unchecks it", async () => {
      const todo = await addTodo({ dueDate: "2026-06-09" });
      const checked = lifeTodoSchema.parse((await request(ctx.app).post(`/v1/life/todos/${String(todo.id)}/check`).send({ isDone: true }).expect(200)).body);
      expect(checked.doneOn).toBe("2026-06-10");
      const open = lifeTodoSchema.parse((await request(ctx.app).post(`/v1/life/todos/${String(todo.id)}/check`).send({ isDone: false }).expect(200)).body);
      expect([open.doneOn, open.dueState]).toEqual([null, "late"]);
    });

    it("keeps the first day of a to-do checked twice", async () => {
      const todo = await addTodo();
      await request(ctx.app).post(`/v1/life/todos/${String(todo.id)}/check`).send({ isDone: true }).expect(200);
      ctx.clock.set(local(2026, 6, 12));
      const again = lifeTodoSchema.parse((await request(ctx.app).post(`/v1/life/todos/${String(todo.id)}/check`).send({ isDone: true }).expect(200)).body);
      expect(again.doneOn).toBe("2026-06-10");
    });

    it("moves a repeated to-do checked to its next occurrence, still open", async () => {
      const todo = await addTodo({ dueDate: "2026-06-10", repeat: "monthly" });
      const moved = lifeTodoSchema.parse((await request(ctx.app).post(`/v1/life/todos/${String(todo.id)}/check`).send({ isDone: true }).expect(200)).body);
      expect([moved.dueDate, moved.doneOn]).toEqual(["2026-07-10", null]);
    });

    it("moves a repeated to-do checked twice from the same due date once", async () => {
      const todo = await addTodo({ dueDate: "2026-06-10", repeat: "daily" });
      const check = async () => lifeTodoSchema.parse((await request(ctx.app).post(`/v1/life/todos/${String(todo.id)}/check`).send({ isDone: true, fromDueDate: "2026-06-10" }).expect(200)).body).dueDate;
      expect([await check(), await check()]).toEqual(["2026-06-11", "2026-06-11"]);
    });

    it("brings a monthly one on the 31st back on the 31st after a shorter month", async () => {
      // Arrange
      ctx.clock.set(local(2027, 1, 31));
      const todo = await addTodo({ dueDate: "2027-01-31", repeat: "monthly" });
      const check = async () => lifeTodoSchema.parse((await request(ctx.app).post(`/v1/life/todos/${String(todo.id)}/check`).send({ isDone: true }).expect(200)).body).dueDate;

      // Act, Assert
      expect(await check()).toBe("2027-02-28");
      ctx.clock.set(local(2027, 2, 28));
      await request(ctx.app).put(`/v1/life/todos/${String(todo.id)}`).send(todoBody({ title: "Loyer", dueDate: "2027-02-28", repeat: "monthly" })).expect(200);
      expect(await check()).toBe("2027-03-31");
    });

    it("changes a to-do, its checked day kept", async () => {
      const area = await addArea();
      const todo = await addTodo();
      await request(ctx.app).post(`/v1/life/todos/${String(todo.id)}/check`).send({ isDone: true }).expect(200);
      const changed = lifeTodoSchema.parse((await request(ctx.app).put(`/v1/life/todos/${String(todo.id)}`).send(todoBody({ title: "Loyer", filing: { kind: "area", id: area.id } })).expect(200)).body);
      expect([changed.title, changed.filing, changed.doneOn]).toEqual(["Loyer", { kind: "area", id: area.id }, "2026-06-10"]);
    });

    it("« Vider les faites » deletes the checked to-dos only", async () => {
      const done = await addTodo({ title: "Done" });
      const open = await addTodo({ title: "Open" });
      await request(ctx.app).post(`/v1/life/todos/${String(done.id)}/check`).send({ isDone: true }).expect(200);
      await request(ctx.app).post("/v1/life/todos/clear-done").expect(204);
      expect((await read()).todos.map((t) => t.id)).toEqual([open.id]);
    });

    it("deletes a to-do, then answers 404 for it", async () => {
      const todo = await addTodo();
      await request(ctx.app).delete(`/v1/life/todos/${String(todo.id)}`).expect(204);
      await request(ctx.app).delete(`/v1/life/todos/${String(todo.id)}`).expect(404);
      await request(ctx.app).post(`/v1/life/todos/${String(todo.id)}/check`).send({ isDone: true }).expect(404);
    });
  });

  describe("favourites", () => {
    it("adds a global favourite and a filed one, then removes one", async () => {
      // Arrange
      const area = await addArea("Aria");
      const global = favouriteSchema.parse((await request(ctx.app).post("/v1/life/favourites").send({ label: "Mails", url: "https://mail.example.com", filing: null }).expect(201)).body);
      await request(ctx.app).post("/v1/life/favourites").send({ label: "Figma", url: "http://figma.example.com", filing: { kind: "area", id: area.id } }).expect(201);

      // Act
      await request(ctx.app).delete(`/v1/life/favourites/${String(global.id)}`).expect(204);

      // Assert
      expect((await read()).favourites).toEqual([{ id: global.id + 1, label: "Figma", url: "http://figma.example.com", filing: { kind: "area", id: area.id } }]);
      await request(ctx.app).delete(`/v1/life/favourites/${String(global.id)}`).expect(404);
    });

    it("changes a favourite's label, address and filing, and answers 404 for an unknown one", async () => {
      const area = await addArea("Aria");
      const fav = favouriteSchema.parse((await request(ctx.app).post("/v1/life/favourites").send({ label: "Mails", url: "https://mail.example.com", filing: null }).expect(201)).body);
      const changed = favouriteSchema.parse((await request(ctx.app).put(`/v1/life/favourites/${String(fav.id)}`).send({ label: "Boîte", url: "https://box.example.com", filing: { kind: "area", id: area.id } }).expect(200)).body);
      expect(changed).toEqual({ id: fav.id, label: "Boîte", url: "https://box.example.com", filing: { kind: "area", id: area.id } });
      expect((await read()).favourites).toEqual([changed]);
      await request(ctx.app).put(`/v1/life/favourites/${String(fav.id)}`).send({ label: "X", url: "javascript:alert(1)", filing: null }).expect(400);
      await request(ctx.app).put(`/v1/life/favourites/${String(fav.id + 1)}`).send({ label: "X", url: "https://x.example.com", filing: null }).expect(404);
    });

    it("refuses an address that is not http or https", async () => {
      for (const url of ["javascript:alert(1)", "file:///C:/x", "ftp://example.com", "pas une adresse"]) {
        await request(ctx.app).post("/v1/life/favourites").send({ label: "X", url, filing: null }).expect(400);
      }
    });
  });

  // `app` FR-14: every write passes the host guard.
  it("refuses a write from a foreign origin", async () => {
    await request(ctx.app).post("/v1/life/areas").set("Origin", "https://evil.example.com").send({ name: "Maison", color: "id-1" }).expect(403);
    expect((await read()).areas).toEqual([]);
  });

  describe("reminders", () => {
    const DEVICE = { endpoint: "https://push.example.com/device-1", keys: { p256dh: "p256dh-key", auth: "auth-key" } };
    const notifications = async () => notificationsSchema.parse((await request(ctx.app).get("/v1/notifications").expect(200)).body).notifications;

    beforeEach(async () => {
      await request(ctx.app).post("/v1/push/devices").send(DEVICE).expect(204);
    });

    it("raises once at its moment, on every device and in the centre, with its filing", async () => {
      // Arrange
      const area = await addArea("Maison");
      const project = await addProject(area.id, "Salle de bain");
      const todo = await addTodo({ title: "Appeler le plombier", filing: { kind: "project", id: project.id }, dueDate: "2026-06-10", reminderTime: "16:00" });
      ctx.clock.set(local(2026, 6, 10, 15, 59));
      await ctx.lifeReminders.tick();
      expect(ctx.pushes).toEqual([]);

      // Act
      ctx.clock.set(local(2026, 6, 10, 16, 0));
      await ctx.lifeReminders.tick();
      await ctx.lifeReminders.tick();

      // Assert
      expect(ctx.pushes.map((p) => p.payload)).toEqual([{ title: "Rappel · Salle de bain", body: "Appeler le plombier", tag: `reminder-${String(todo.id)}`, url: `/life/todo?todo=${String(todo.id)}` }]);
      expect((await notifications()).map((n) => [n.state, n.sessionId, n.projectName, n.title])).toEqual([["reminder", String(todo.id), "Salle de bain", "Appeler le plombier"]]);
    });

    it("raises whatever the notify choice says", async () => {
      await request(ctx.app).put("/v1/notify").send({ states: [], flagged: [], notify: [], projects: {} }).expect(200);
      await addTodo({ dueDate: "2026-06-10", reminderTime: "08:00" });
      await ctx.lifeReminders.tick();
      expect(ctx.pushes.map((p) => p.payload.title)).toEqual(["Rappel"]);
    });

    it("raises once at the next start a reminder missed while stopped", async () => {
      await addTodo({ dueDate: "2026-06-08", reminderTime: "10:00" });
      await ctx.lifeReminders.tick();
      await ctx.lifeReminders.tick();
      expect(ctx.pushes).toHaveLength(1);
    });

    it("raises again once its time changed", async () => {
      // Arrange
      const todo = await addTodo({ dueDate: "2026-06-10", reminderTime: "08:00" });
      await ctx.lifeReminders.tick();

      // Act
      await request(ctx.app).put(`/v1/life/todos/${String(todo.id)}`).send(todoBody({ dueDate: "2026-06-10", reminderTime: "11:00" })).expect(200);
      await ctx.lifeReminders.tick();
      ctx.clock.set(local(2026, 6, 10, 11, 0));
      await ctx.lifeReminders.tick();

      // Assert
      expect(ctx.pushes).toHaveLength(2);
    });

    it("raises a repeated one again at its next occurrence", async () => {
      const todo = await addTodo({ dueDate: "2026-06-10", reminderTime: "08:00", repeat: "daily" });
      await ctx.lifeReminders.tick();
      await request(ctx.app).post(`/v1/life/todos/${String(todo.id)}/check`).send({ isDone: true }).expect(200);
      await ctx.lifeReminders.tick();
      ctx.clock.set(local(2026, 6, 11, 8, 0));
      await ctx.lifeReminders.tick();
      expect(ctx.pushes).toHaveLength(2);
    });

    it("never raises a checked to-do", async () => {
      const todo = await addTodo({ dueDate: "2026-06-10", reminderTime: "08:00" });
      await request(ctx.app).post(`/v1/life/todos/${String(todo.id)}/check`).send({ isDone: true }).expect(200);
      await ctx.lifeReminders.tick();
      expect(ctx.pushes).toEqual([]);
      const [row] = await ctx.db.select().from(lifeTodos).where(eq(lifeTodos.id, todo.id));
      expect(row?.remindedFor).toBeNull();
    });

    it("keeps a reminder whose centre entry failed for the next tick", async () => {
      // Arrange: the centre's table out of reach, so that its insert fails.
      const todo = await addTodo({ dueDate: "2026-06-10", reminderTime: "08:00" });
      await ctx.db.execute(sql`ALTER TABLE notifications RENAME TO notifications_off`);
      try {
        // Act
        await ctx.lifeReminders.tick();
      } finally {
        await ctx.db.execute(sql`ALTER TABLE notifications_off RENAME TO notifications`);
      }

      // Assert
      const [row] = await ctx.db.select().from(lifeTodos).where(eq(lifeTodos.id, todo.id));
      expect([row?.remindedFor, ctx.pushes.length]).toEqual([null, 0]);
      await ctx.lifeReminders.tick();
      expect([ctx.pushes.length, (await notifications()).length]).toEqual([1, 1]);
    });

    it("records the reminder in the centre when no device is registered", async () => {
      await request(ctx.app).post("/v1/push/devices").send(DEVICE).expect(204);
      await ctx.reset();
      ctx.clock.set(local(2026, 6, 10));
      await addTodo({ dueDate: "2026-06-10", reminderTime: "08:00" });
      await ctx.lifeReminders.tick();
      expect([ctx.pushes.length, (await notifications()).length]).toEqual([0, 1]);
    });
  });
});
