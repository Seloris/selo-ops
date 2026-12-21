import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { projectScratchpads } from "../../src/features/projects/projects.table.js";
import { buildExportSheet, buildProjectFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `project` BR-42: each listed project's « Bloc-notes », in Selo Ops' own database.

describe("/v1/projects/:id/scratchpad", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const addProject = (root: string) => {
    ctx.seed.project(buildProjectFile({ root, repo: `${root}/.git`, sheets: [buildExportSheet()] }));
    return rootKeyOf(root);
  };
  const read = (id: string) => request(ctx.app).get(`/v1/projects/${id}/scratchpad`);
  const save = (id: string, body: object) => request(ctx.app).put(`/v1/projects/${id}/scratchpad`).send(body);

  it("is empty until the person writes in it", async () => {
    const id = addProject("C:/code/ledger-api");
    const res = await read(id).expect(200);
    expect(res.body).toEqual({ text: "" });
  });

  it("saves the text as typed, the last save winning", async () => {
    // Arrange
    const id = addProject("C:/code/ledger-api");

    // Act
    await save(id, { text: "premier" }).expect(200);
    const res = await save(id, { text: "  Relire la PR\n- devis A\n" }).expect(200);
    await save(id, { text: "  Relire la PR\n- devis A\n" }).expect(200);

    // Assert
    expect(res.body).toEqual({ text: "  Relire la PR\n- devis A\n" });
    expect((await read(id)).body).toEqual({ text: "  Relire la PR\n- devis A\n" });
    expect(await ctx.db.select().from(projectScratchpads)).toEqual([{ projectId: id, text: "  Relire la PR\n- devis A\n" }]);
  });

  it("keeps one text per project", async () => {
    const [a, b] = [addProject("C:/code/ledger-api"), addProject("C:/code/harbor-mobile")];
    await save(a, { text: "a" }).expect(200);
    expect((await read(b)).body).toEqual({ text: "" });
    await save(b, { text: "b" }).expect(200);
    expect((await read(a)).body).toEqual({ text: "a" });
  });

  it("empties a text", async () => {
    const id = addProject("C:/code/ledger-api");
    await save(id, { text: "texte" }).expect(200);
    await save(id, { text: "" }).expect(200);
    expect((await read(id)).body).toEqual({ text: "" });
  });

  it("refuses a text over 20 000 characters or missing, and keeps the one saved", async () => {
    const id = addProject("C:/code/ledger-api");
    await save(id, { text: "gardé" }).expect(200);
    await save(id, { text: "x".repeat(20_001) }).expect(400);
    await save(id, {}).expect(400);
    await save(id, { text: 12 }).expect(400);
    expect((await read(id)).body).toEqual({ text: "gardé" });
    await save(id, { text: "x".repeat(20_000) }).expect(200);
  });

  it("answers 404 for a project Selo Ops does not list, and writes nothing", async () => {
    await read("C--code-unknown").expect(404);
    await save("C--code-unknown", { text: "x" }).expect(404);
    expect(await ctx.db.select().from(projectScratchpads)).toEqual([]);
  });
});
