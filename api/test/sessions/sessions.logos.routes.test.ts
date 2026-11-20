import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { projectLogosSchema } from "../../src/features/sessions/sessions.schema.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { createTestContext } from "../setup.js";

// sessions-live FR-118, FR-119: a project's logo, kept by Selo Ops, the same on every device.

const SELO_OPS = "C:/code/selo-ops/.git";
const LEDGER = "C:/code/ledger-api/.git";
const LOGO = { initials: "SO", background: "#0f766e", foreground: null };

describe("project logos", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const logos = async () => projectLogosSchema.parse((await request(ctx.app).get("/v1/project-logos").expect(200)).body).logos;
  const save = (body: Record<string, unknown>) => request(ctx.app).put("/v1/project-logos").send(body);

  it("serves no logo while none is saved", async () => {
    // Act / Assert
    expect(await logos()).toEqual({});
  });

  it("keeps each project's logo, by its id, and serves them all", async () => {
    // Act
    await save({ projectId: SELO_OPS, logo: LOGO }).expect(200);
    const saved = await save({ projectId: LEDGER, logo: { initials: "L", background: "#334155", foreground: "#FFD700" } }).expect(200);

    // Assert
    const expected = { [SELO_OPS]: LOGO, [LEDGER]: { initials: "L", background: "#334155", foreground: "#FFD700" } };
    expect(saved.body.logos).toEqual(expected);
    expect(await logos()).toEqual(expected);
  });

  it("removes a project's logo on null, leaving the others", async () => {
    // Arrange
    await save({ projectId: SELO_OPS, logo: LOGO }).expect(200);
    await save({ projectId: LEDGER, logo: LOGO }).expect(200);

    // Act
    await save({ projectId: SELO_OPS, logo: null }).expect(200);

    // Assert
    expect(await logos()).toEqual({ [LEDGER]: LOGO });
  });

  it.each([
    ["three initials", { ...LOGO, initials: "SOP" }],
    ["no initials", { ...LOGO, initials: "" }],
    ["a space in the initials", { ...LOGO, initials: "S " }],
    ["a background that is no #rrggbb", { ...LOGO, background: "red;position:fixed" }],
    ["a text colour that is no #rrggbb", { ...LOGO, foreground: "#fff" }],
    ["an unknown key", { ...LOGO, shape: "round" }],
  ])("refuses %s and saves nothing", async (_case, logo) => {
    // Act
    const res = await save({ projectId: SELO_OPS, logo });

    // Assert
    expect(res.status).toBe(400);
    expect(await logos()).toEqual({});
  });

  it("lets an id such as __proto__ reach no object's prototype", async () => {
    // Arrange
    await save({ projectId: LEDGER, logo: LOGO }).expect(200);

    // Act
    await save({ projectId: "__proto__", logo: LOGO }).expect(200);

    // Assert
    expect(await logos()).toEqual({ [LEDGER]: LOGO });
    expect(({} as Record<string, unknown>).initials).toBeUndefined();
  });

  it("keeps the other logos when a stored entry is unreadable", async () => {
    // Arrange
    await ctx.db.insert(appSettings).values({ key: "projectLogos", value: { [LEDGER]: LOGO, [SELO_OPS]: { initials: "TOO LONG" } } });

    // Act
    const saved = await save({ projectId: "C:/code/notes/.git", logo: LOGO }).expect(200);

    // Assert
    expect(saved.body.logos).toEqual({ [LEDGER]: LOGO, "C:/code/notes/.git": LOGO });
  });

  it("refuses a request without a project id", async () => {
    // Act / Assert
    await save({ projectId: "", logo: LOGO }).expect(400);
  });
});
