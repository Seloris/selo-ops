import { mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LaunchError } from "../../src/features/launches/launches.launcher.js";
import { folderListSchema } from "../../src/features/projects/projects.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile } from "../factories.js";
import { createTestContext } from "../setup.js";

// `project` BR-74, BR-75: the folder proposed for a new project, and the folders of one folder; real folders, a fake launcher.

const slash = (path: string) => path.replace(/\\/g, "/");

describe("GET /v1/folders", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    // `project` BR-67: nothing missing for an add.
    ctx.prerequisites.install("selo-flow");
    ctx.prerequisites.install("selo-feed");
  });

  const folder = (name: string) => realpathSync.native(ctx.code.folder(name));
  const list = (path?: string) => request(ctx.app).get("/v1/folders").query(path === undefined ? {} : { path });
  const listed = async (path?: string) => folderListSchema.parse((await list(path).expect(200)).body);
  const refusalOf = (res: request.Response) => [res.status, (res.body as ProblemDetails).code];
  const project = (path: string) => ctx.seed.project(buildProjectFile({ root: slash(path), repo: `${slash(path)}/.git` }));
  const turnCliOn = () => request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  const add = (path: string, kind = "new") => request(ctx.app).post("/v1/projects").send({ path, kind, mode: "attached", isAutoMode: false });

  describe("the folder proposed, with no path", () => {
    it("is the home folder when Selo Ops lists no project and none was added", async () => {
      expect((await listed()).path).toBe(ctx.homeDir);
    });

    it("is the folder that directly holds the most listed projects, one gone passed over", async () => {
      // Arrange
      for (const name of ["few/a", "most/a", "most/b", "most/nested/c"]) project(folder(name));
      for (const name of ["a", "b", "c"]) project(join(folder("."), "gone", name));

      // Act
      const { path } = await listed();

      // Assert
      expect(path).toBe(folder("most"));
    });

    it("is the parent of the last new project added, until that folder is gone", async () => {
      // Arrange
      await turnCliOn();
      for (const name of ["most/a", "most/b"]) project(folder(name));
      await add(join(folder("first"), "app")).expect(201);
      await add(join(folder("last"), "app")).expect(201);

      // Act
      const kept = await listed();
      rmSync(folder("last"), { recursive: true });
      const gone = await listed();

      // Assert
      expect(kept.path).toBe(join(dirname(folder("first")), "last"));
      expect(gone.path).toBe(folder("most"));
    });

    it("is the parent of a new project kept until Claude Code trusts it, which goes on as an existing folder", async () => {
      // Arrange
      await turnCliOn();
      ctx.trust.write({ projects: {} });

      // Act
      await add(join(folder("waiting"), "app")).expect(409);

      // Assert
      expect((await listed()).path).toBe(folder("waiting"));
    });

    it("is not changed by an existing folder, a refused add or a launch that fails", async () => {
      // Arrange
      await turnCliOn();
      await add(join(folder("kept"), "app")).expect(201);
      writeFileSync(join(folder("other/full"), "notes.txt"), "x");

      // Act
      await add(folder("other/existing"), "existing").expect(201);
      await add(folder("other/full")).expect(422);
      ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));
      const failed = await add(join(folder("other"), "app"));

      // Assert
      expect(failed.status).toBeGreaterThanOrEqual(400);
      expect((await listed()).path).toBe(folder("kept"));
    });
  });

  it("lists a folder's folders by name, a link to one included, its files and a broken link left out", async () => {
    // Arrange
    const root = folder("root");
    for (const name of ["beta", "Alpha", ".hidden"]) mkdirSync(join(root, name));
    writeFileSync(join(root, "notes.txt"), "x");
    symlinkSync(folder("target"), join(root, "link"), "junction");
    symlinkSync(folder("removed"), join(root, "broken"), "junction");
    rmSync(folder("removed"), { recursive: true });

    // Act
    const answer = await listed(root);

    // Assert
    expect(answer).toEqual({ path: root, parent: dirname(root), folders: [".hidden", "Alpha", "beta", "link"].map((name) => ({ name, path: join(root, name) })), isCut: false });
  });

  it("lists an empty folder", async () => {
    expect(await listed(folder("empty"))).toMatchObject({ folders: [], isCut: false });
  });

  it("gives the first 500 folders, and says the list is cut only beyond", async () => {
    // Arrange
    const root = folder("many");
    for (let i = 0; i < 500; i++) mkdirSync(join(root, `d${String(i).padStart(3, "0")}`));

    // Act
    const whole = await listed(root);
    mkdirSync(join(root, "d500"));
    const cut = await listed(root);

    // Assert
    expect([whole.folders.length, whole.isCut]).toEqual([500, false]);
    expect([cut.folders.length, cut.folders.at(-1)?.name, cut.isCut]).toEqual([500, "d499", true]);
  });

  it("refuses a missing folder, a file, a relative path and a network path", async () => {
    // Arrange
    const file = join(folder("files"), "a.txt");
    writeFileSync(file, "x");

    // Act
    const answers = [await list(join(folder("files"), "nowhere")), await list(file), await list("code/app"), await list("\\\\server\\share")];

    // Assert
    expect(answers.map(refusalOf)).toEqual([[404, "folder_missing"], [422, "not_a_folder"], [422, "path_not_absolute"], [422, "network_path"]]);
  });

  it("refuses a path given twice or too long", async () => {
    expect((await request(ctx.app).get("/v1/folders?path=a&path=b")).status).toBe(400);
    expect((await list("a".repeat(1_001))).status).toBe(400);
  });
});
