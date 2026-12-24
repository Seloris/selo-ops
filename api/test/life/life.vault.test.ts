import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { lifeAreaSchema, lifeProjectSchema, lifeSchema, noteSchema, notesResponseSchema } from "../../src/features/life/life.schema.js";
import { createVault } from "../../src/features/life/life.vault.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import { settingsSchema } from "../../src/features/settings/settings.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { createRepoTemplate, createTestContext } from "../setup.js";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

// A local identity and no signing nor hooks: the person's global git config never reaches the tests.
function configure(dir: string) {
  git(dir, "config", "user.name", "Test");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "commit.gpgsign", "false");
  git(dir, "config", "core.hooksPath", "no-hooks");
}

// `life` BR-04, BR-06: a vault cloned from a local bare repository standing for GitHub, never a real remote; its first note
// in `LifeOS`, or at its root as in a vault of before (`life` BR-10).
function makeVaultRepos(base: string, first: string) {
  const origin = join(base, "origin.git");
  git(base, "init", "-q", "--bare", origin);
  git(origin, "symbolic-ref", "HEAD", "refs/heads/main");
  const dir = join(base, "vault");
  git(base, "clone", "-q", origin, dir);
  git(dir, "symbolic-ref", "HEAD", "refs/heads/main");
  configure(dir);
  // A first commit pushed, so that the remote branch exists.
  mkdirSync(dirname(join(dir, first)), { recursive: true });
  writeFileSync(join(dir, first), "Bienvenue\n");
  git(dir, "add", first);
  git(dir, "commit", "-q", "-m", "start");
  git(dir, "push", "-q", "origin", "HEAD");
}
const copyVault = createRepoTemplate((base) => makeVaultRepos(base, "LifeOS/Accueil.md"));
const copyVaultOfBefore = createRepoTemplate((base) => makeVaultRepos(base, "Accueil.md"));

function createVaultRepos({ isAtRoot = false } = {}) {
  const base = mkdtempSync(join(tmpdir(), "selo-ops-vault-"));
  (isAtRoot ? copyVaultOfBefore : copyVault)(base);
  const origin = join(base, "origin.git");
  const dir = join(base, "vault");
  git(dir, "remote", "set-url", "origin", origin);
  const clone = (name: string) => {
    const other = join(base, name);
    git(base, "clone", "-q", origin, other);
    configure(other);
    return other;
  };
  return { base, origin, dir, clone };
}

describe("LifeOS vault", { timeout: 30_000 }, () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let repos: ReturnType<typeof createVaultRepos>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    repos = createVaultRepos();
  });

  // `settings` BR-37: « Coffre », saved with Selo Ops' own settings.
  const saveVault = (vault: string | null) => request(ctx.app).patch("/v1/settings").send({ seloOps: { vault } });
  const setVault = async (path = repos.dir) => settingsSchema.parse((await saveVault(path).expect(200)).body).seloOps.vault;
  const vaultState = async () => lifeSchema.parse((await request(ctx.app).get("/v1/life").expect(200)).body).vault;
  // `life` BR-04: the notes' folder.
  const lifeDir = () => join(repos.dir, "LifeOS");
  const create = async (title: string, filing: unknown = null) => noteSchema.parse((await request(ctx.app).post("/v1/life/notes").send({ title, filing }).expect(201)).body);
  const readNote = async (path: string) => noteSchema.parse((await request(ctx.app).get("/v1/life/notes/one").query({ path }).expect(200)).body);
  const save = (path: string, body: Record<string, unknown>) => request(ctx.app).put("/v1/life/notes/one").query({ path }).send(body);
  const subjects = () => git(repos.dir, "log", "--format=%s").split("\n");
  const originFiles = () => git(repos.origin, "-c", "core.quotepath=off", "ls-tree", "-r", "--name-only", "main").split("\n");
  const addArea = async (name: string) => lifeAreaSchema.parse((await request(ctx.app).post("/v1/life/areas").send({ name, color: "id-3" }).expect(201)).body);
  const addProject = async (areaId: number, name: string) => lifeProjectSchema.parse((await request(ctx.app).post("/v1/life/projects").send({ areaId, name, description: "", dueDate: null }).expect(201)).body);

  describe("the folder", () => {
    it("is set when it is a git checkout with an origin remote, its LifeOS and Artefacts folders made", async () => {
      // Act
      const saved = await setVault();

      // Assert
      expect(saved).toBe(repos.dir);
      expect(await vaultState()).toEqual({ path: repos.dir, state: "saved", syncedAt: null, error: null });
      expect(settingsSchema.parse((await request(ctx.app).get("/v1/settings").expect(200)).body).seloOps.vault).toBe(repos.dir);
      expect([existsSync(lifeDir()), existsSync(join(repos.dir, "Artefacts"))]).toEqual([true, true]);
    });

    it("refuses a missing folder, a relative path, a folder that is no checkout and one without origin, nothing written", async () => {
      // Arrange
      const plain = join(repos.base, "plain");
      mkdirSync(plain);
      const local = join(repos.base, "local");
      mkdirSync(local);
      git(local, "init", "-q");
      const cases: [string, string][] = [
        [join(repos.base, "absent"), "vault_missing"],
        ["vault", "vault_missing"],
        [plain, "vault_not_git"],
        [local, "vault_no_origin"],
      ];

      ctx.settings.write('{"env":{}}');

      // Act, Assert
      for (const [path, code] of cases) {
        const res = await request(ctx.app).patch("/v1/settings").send({ SELO_COMMITS: "auto", seloOps: { vault: path } });
        expect([path, res.status, (res.body as ProblemDetails).errors]).toEqual([path, 400, { "body.seloOps.vault": [code] }]);
      }
      expect(await vaultState()).toMatchObject({ path: null, state: "none" });
      expect(ctx.settings.read()).toBe('{"env":{}}');
      expect([existsSync(join(plain, "LifeOS")), existsSync(join(local, "Artefacts"))]).toEqual([false, false]);
    });

    it("is removed when emptied, its notes refused again and its folder left", async () => {
      // Arrange
      await setVault();

      // Act
      const res = await saveVault(null).expect(200);

      // Assert
      expect(settingsSchema.parse(res.body).seloOps.vault).toBeNull();
      expect(await vaultState()).toEqual({ path: null, state: "none", syncedAt: null, error: null });
      await request(ctx.app).get("/v1/life/notes").expect(409);
      expect(existsSync(join(lifeDir(), "Accueil.md"))).toBe(true);
    });

    it("is no change when the folder set is sent again, however written: nothing checked, its sync state kept", async () => {
      // Arrange
      await setVault();
      await createAppSettingsRepository(ctx.db).write("lifeVaultSync", { state: "failed", at: "2026-06-10T08:00:00.000Z", error: "boom" });
      git(repos.dir, "remote", "remove", "origin");
      const again = process.platform === "win32" ? `${repos.dir.toUpperCase()}\\` : `${repos.dir}/`;

      // Act
      await saveVault(again).expect(200);

      // Assert
      expect(await vaultState()).toEqual({ path: repos.dir, state: "failed", syncedAt: "2026-06-10T08:00:00.000Z", error: "boom" });
    });

    it("is saved while Claude Code's settings file is unreadable", async () => {
      // Arrange
      ctx.settings.write("{ not json");

      // Act
      const saved = await setVault();

      // Assert
      expect([saved, (await vaultState()).state]).toEqual([repos.dir, "saved"]);
      expect(ctx.settings.read()).toBe("{ not json");
    });

    it("moves to another folder, the first left as it is", async () => {
      // Arrange
      await setVault();
      const second = createVaultRepos();

      // Act
      const saved = await setVault(second.dir);

      // Assert
      expect(saved).toBe(second.dir);
      expect(notesResponseSchema.parse((await request(ctx.app).get("/v1/life/notes").expect(200)).body).notes.map((n) => n.path)).toEqual(["Accueil.md"]);
      await create("Courses");
      expect([existsSync(join(second.dir, "LifeOS", "Courses.md")), existsSync(join(lifeDir(), "Courses.md"))]).toEqual([true, false]);
    });

    it("never rearranges a folder newly saved: LifeOS and Artefacts made, its root markdown left, nothing committed", async () => {
      // Arrange
      repos = createVaultRepos({ isAtRoot: true });
      const before = subjects();

      // Act
      await setVault();
      const notes = notesResponseSchema.parse((await request(ctx.app).get("/v1/life/notes").expect(200)).body).notes;

      // Assert
      expect(notes).toEqual([]);
      expect([existsSync(join(repos.dir, "Accueil.md")), existsSync(lifeDir()), existsSync(join(repos.dir, "Artefacts"))]).toEqual([true, true, true]);
      expect(subjects()).toEqual(before);
    });

    it("leaves a vault of before that already has LifeOS as it is, its root markdown included", async () => {
      // Arrange
      writeFileSync(join(repos.dir, "Racine.md"), "x");
      await createAppSettingsRepository(ctx.db).write("lifeVault", { path: repos.dir });
      const before = subjects();

      // Act
      const notes = notesResponseSchema.parse((await request(ctx.app).get("/v1/life/notes").expect(200)).body).notes;

      // Assert
      expect(notes.map((n) => n.path)).toEqual(["Accueil.md"]);
      expect(existsSync(join(repos.dir, "Racine.md"))).toBe(true);
      expect(subjects()).toEqual(before);
    });

    it("moves a vault of before's notes into LifeOS in one commit, Artefacts, dot folders and other files left", async () => {
      // Arrange
      repos = createVaultRepos({ isAtRoot: true });
      await createAppSettingsRepository(ctx.db).write("lifeVault", { path: repos.dir });
      mkdirSync(join(repos.dir, "Areas", "Aria"), { recursive: true });
      writeFileSync(join(repos.dir, "Areas", "Aria", "Vision.md"), "[[Accueil]]");
      mkdirSync(join(repos.dir, "Artefacts", "atelier"), { recursive: true });
      writeFileSync(join(repos.dir, "Artefacts", "atelier", "spec.md"), "x");
      mkdirSync(join(repos.dir, ".obsidian"));
      writeFileSync(join(repos.dir, ".obsidian", "Caché.md"), "x");
      writeFileSync(join(repos.dir, "image.png"), "x");
      git(repos.dir, "add", "-A");
      git(repos.dir, "commit", "-q", "-m", "notes of before");
      const before = subjects().length;

      // Act
      const notes = notesResponseSchema.parse((await request(ctx.app).get("/v1/life/notes").expect(200)).body).notes;
      await request(ctx.app).get("/v1/life/notes").expect(200);

      // Assert
      expect(notes.map((n) => n.path).sort()).toEqual(["Accueil.md", "Areas/Aria/Vision.md"]);
      expect(readFileSync(join(lifeDir(), "Areas", "Aria", "Vision.md"), "utf8")).toBe("[[Accueil]]");
      expect([existsSync(join(repos.dir, "Accueil.md")), existsSync(join(repos.dir, "Areas"))]).toEqual([false, false]);
      expect([existsSync(join(repos.dir, "Artefacts", "atelier", "spec.md")), existsSync(join(repos.dir, ".obsidian", "Caché.md")), existsSync(join(repos.dir, "image.png"))]).toEqual([true, true, true]);
      // One commit, the second read none.
      expect([subjects().length, subjects()[0]]).toEqual([before + 1, "lifeos: move the notes into LifeOS"]);
      expect(git(repos.dir, "status", "--porcelain")).toBe("");
    });

    it("counts a vault of before's notes where they are on the summary, never moving them", async () => {
      // Arrange
      repos = createVaultRepos({ isAtRoot: true });
      await createAppSettingsRepository(ctx.db).write("lifeVault", { path: repos.dir });
      const before = subjects();

      // Act
      const counts = lifeSchema.parse((await request(ctx.app).get("/v1/life").expect(200)).body).counts;

      // Assert
      expect(counts.notes).toBe(1);
      expect([existsSync(lifeDir()), subjects()]).toEqual([false, before]);
    });

    it("puts every note back when another program refuses a move part-way, even one refused again, then moves them all", async () => {
      // Arrange: a fake rename refusing the second note, then the first one's put-back.
      repos = createVaultRepos({ isAtRoot: true });
      mkdirSync(join(repos.dir, "Areas"));
      writeFileSync(join(repos.dir, "Areas", "Plan.md"), "x");
      writeFileSync(join(repos.dir, "Zeta.md"), "x");
      const appSettings = createAppSettingsRepository(ctx.db);
      await appSettings.write("lifeVault", { path: repos.dir });
      let refusals = [2, 3];
      let calls = 0;
      const busy = Object.assign(new Error("busy"), { code: "EPERM" });
      const rename = (from: string, to: string) => {
        calls += 1;
        if (refusals.includes(calls)) throw busy;
        renameSync(from, to);
      };
      const vault = createVault({ appSettings, catalog: async () => ({ areas: [], projects: [] }), clock: ctx.clock, rename });
      const before = subjects();

      // Act
      const refused = await vault.list().catch((error: unknown) => error);

      // Assert: the first refusal said, LifeOS never made, the note refused twice kept in the dot folder.
      expect(refused).toMatchObject({ code: "folder_busy" });
      expect(existsSync(lifeDir())).toBe(false);
      expect(subjects()).toEqual(before);
      const left = ["Accueil.md", "Areas/Plan.md", "Zeta.md"].filter((rel) => !existsSync(join(repos.dir, rel)));
      expect(left).toHaveLength(1);
      expect(existsSync(join(repos.dir, ".lifeos-move", left[0] ?? ""))).toBe(true);

      // Act: the next read, nothing refused.
      refusals = [];
      const notes = (await vault.list()).notes.map((n) => n.path).sort();

      // Assert
      expect(notes).toEqual(["Accueil.md", "Areas/Plan.md", "Zeta.md"]);
      expect([existsSync(join(repos.dir, ".lifeos-move")), subjects().length, subjects()[0]]).toEqual([false, before.length + 1, "lifeos: move the notes into LifeOS"]);
      expect(git(repos.dir, "status", "--porcelain")).toBe("");
    });

    it("refuses the notes while no folder is set", async () => {
      const res = await request(ctx.app).get("/v1/life/notes");
      expect([res.status, (res.body as ProblemDetails).code]).toEqual([409, "vault_not_set"]);
    });
  });

  describe("notes", () => {
    beforeEach(async () => {
      await setVault();
    });

    it("creates a note in its filing's folder, committed, and reads its filing back", async () => {
      // Arrange
      const area = await addArea("Aria");
      const project = await addProject(area.id, "Aria Cuisine");

      // Act
      const root = await create("Idées");
      const ofArea = await create("Vision Aria", { kind: "area", id: area.id });
      const ofProject = await create("Plan de lancement", { kind: "project", id: project.id });

      // Assert
      expect([root.path, root.filing]).toEqual(["Idées.md", null]);
      expect([ofArea.path, ofArea.filing]).toEqual(["Areas/Aria/Vision Aria.md", { kind: "area", id: area.id }]);
      expect([ofProject.path, ofProject.filing]).toEqual(["Areas/Aria/Aria Cuisine/Plan de lancement.md", { kind: "project", id: project.id }]);
      expect(ofProject.absolutePath).toBe(join(lifeDir(), "Areas", "Aria", "Aria Cuisine", "Plan de lancement.md"));
      expect(subjects().slice(0, 3)).toEqual(["lifeos: add Plan de lancement", "lifeos: add Vision Aria", "lifeos: add Idées"]);
      expect(git(repos.dir, "status", "--porcelain")).toBe("");
    });

    it("creates a note beside another one, in its folder whatever its filing", async () => {
      mkdirSync(join(lifeDir(), "Journal"));
      writeFileSync(join(lifeDir(), "Journal", "Lundi.md"), "[[Mardi]]");
      const created = noteSchema.parse((await request(ctx.app).post("/v1/life/notes").send({ title: "Mardi", filing: null, besidePath: "Journal/Lundi.md" }).expect(201)).body);
      expect([created.path, created.filing]).toEqual(["Journal/Mardi.md", null]);
      expect((await readNote(created.path)).backlinks).toEqual([{ path: "Journal/Lundi.md", title: "Lundi" }]);
      await request(ctx.app).post("/v1/life/notes").send({ title: "Mercredi", filing: null, besidePath: "../outside.md" }).expect(404);
    });

    it("refuses a title taken in LifeOS, case ignored, and one a Windows file cannot hold", async () => {
      await create("Recettes");
      const area = await addArea("Maison");
      const taken = await request(ctx.app).post("/v1/life/notes").send({ title: "recettes", filing: { kind: "area", id: area.id } });
      expect([taken.status, (taken.body as ProblemDetails).code]).toEqual([409, "title_taken"]);
      for (const title of ["a/b", "Pourquoi ?", "NUL", "Fin.", "[[x]]", ".cachée"]) {
        const res = await request(ctx.app).post("/v1/life/notes").send({ title, filing: null });
        expect([title, res.status, (res.body as ProblemDetails).code]).toEqual([title, 422, "invalid_title"]);
      }
    });

    it("lists the notes the latest first, under LifeOS only, outside dot folders, filtered on title and text", async () => {
      // Arrange
      mkdirSync(join(lifeDir(), ".obsidian"));
      writeFileSync(join(lifeDir(), ".obsidian", "Caché.md"), "x");
      writeFileSync(join(lifeDir(), "Écrite à la main.md"), "pâte à pizza");
      writeFileSync(join(repos.dir, "Artefacts", "Courses.md"), "pizza");
      writeFileSync(join(repos.dir, "Hors LifeOS.md"), "pizza");
      const note = await create("Courses");
      await save(note.path, { version: note.version, text: "Farine, levure" }).expect(200);

      // Act
      const all = notesResponseSchema.parse((await request(ctx.app).get("/v1/life/notes").expect(200)).body).notes;
      const pizza = notesResponseSchema.parse((await request(ctx.app).get("/v1/life/notes").query({ q: "PIZZA" }).expect(200)).body).notes;

      // Assert
      expect(all.map((n) => n.title).sort()).toEqual(["Accueil", "Courses", "Écrite à la main"]);
      expect(all[0]?.title).toBe("Courses");
      expect(pizza.map((n) => n.title)).toEqual(["Écrite à la main"]);
      expect((await request(ctx.app).get("/v1/life").expect(200)).body).toMatchObject({ counts: { notes: 3 } });
    });

    it("saves a note's text, committed", async () => {
      const note = await create("Courses");
      const saved = noteSchema.parse((await save(note.path, { version: note.version, text: "- [ ] Farine" }).expect(200)).body);
      expect([saved.text, readFileSync(join(lifeDir(), "Courses.md"), "utf8")]).toEqual(["- [ ] Farine", "- [ ] Farine"]);
      expect(saved.version).not.toBe(note.version);
      expect(subjects()[0]).toBe("lifeos: save Courses");
    });

    it("refuses a save of a note whose file changed since it was read, the file left as it is", async () => {
      // Arrange
      const note = await create("Courses");
      writeFileSync(join(lifeDir(), "Courses.md"), "écrit dans Obsidian");

      // Act
      const res = await save(note.path, { version: note.version, text: "écrit dans Selo" });

      // Assert
      expect([res.status, (res.body as ProblemDetails).code]).toEqual([409, "note_changed"]);
      expect(readFileSync(join(lifeDir(), "Courses.md"), "utf8")).toBe("écrit dans Obsidian");
    });

    it("leaves the note as it was when its rename is refused, so that the next save goes through", async () => {
      // Arrange
      await create("Liste");
      const note = await create("Courses");

      // Act
      const refused = await save(note.path, { version: note.version, title: "liste", text: "Farine" });

      // Assert
      expect([refused.status, (refused.body as ProblemDetails).code]).toEqual([409, "title_taken"]);
      expect(readFileSync(join(lifeDir(), "Courses.md"), "utf8")).toBe("");
      await save(note.path, { version: note.version, text: "Farine" }).expect(200);
    });

    it("renames a note and rewrites every link citing it in the same commit", async () => {
      // Arrange
      const cited = await create("Vision");
      const citing = await create("Plan");
      await save(citing.path, { version: citing.version, text: "Voir [[Vision]], [[vision|le cap]] et [[Vision#Cap]]; pas [[Visions]]." }).expect(200);
      const before = subjects().length;

      // Act
      const renamed = noteSchema.parse((await save(cited.path, { version: cited.version, title: "Vision Aria" }).expect(200)).body);

      // Assert
      expect(renamed.path).toBe("Vision Aria.md");
      expect(existsSync(join(lifeDir(), "Vision.md"))).toBe(false);
      expect(readFileSync(join(lifeDir(), "Plan.md"), "utf8")).toBe("Voir [[Vision Aria]], [[Vision Aria|le cap]] et [[Vision Aria#Cap]]; pas [[Visions]].");
      expect(subjects().length).toBe(before + 1);
      expect(git(repos.dir, "status", "--porcelain")).toBe("");
    });

    it("lists the notes citing a note, case ignored", async () => {
      const cited = await create("Vision");
      const citing = await create("Plan");
      await save(citing.path, { version: citing.version, text: "[[vision]]" }).expect(200);
      expect((await readNote(cited.path)).backlinks).toEqual([{ path: "Plan.md", title: "Plan" }]);
      expect((await readNote(citing.path)).backlinks).toEqual([]);
    });

    it("moves a note to another filing", async () => {
      const area = await addArea("Santé");
      const note = await create("Mutuelle");
      const moved = noteSchema.parse((await save(note.path, { version: note.version, filing: { kind: "area", id: area.id } }).expect(200)).body);
      expect([moved.path, moved.filing]).toEqual(["Areas/Santé/Mutuelle.md", { kind: "area", id: area.id }]);
    });

    it("deletes a note, committed", async () => {
      const note = await create("Brouillon");
      await request(ctx.app).delete("/v1/life/notes/one").query({ path: note.path }).expect(204);
      expect([existsSync(join(lifeDir(), "Brouillon.md")), subjects()[0]]).toEqual([false, "lifeos: delete Brouillon"]);
      await request(ctx.app).get("/v1/life/notes/one").query({ path: note.path }).expect(404);
    });

    it("never reads a path outside LifeOS, in a dot folder or that is not markdown", async () => {
      mkdirSync(join(lifeDir(), ".obsidian"));
      writeFileSync(join(lifeDir(), ".obsidian", "a.md"), "x");
      writeFileSync(join(repos.base, "outside.md"), "x");
      writeFileSync(join(repos.dir, "Artefacts", "spec.md"), "x");
      writeFileSync(join(lifeDir(), "notes.txt"), "x");
      // A junction (a folder link on Windows) inside the vault pointing outside it.
      mkdirSync(join(repos.base, "ailleurs"));
      writeFileSync(join(repos.base, "ailleurs", "b.md"), "x");
      symlinkSync(join(repos.base, "ailleurs"), join(lifeDir(), "Lien"), "junction");
      for (const path of ["../outside.md", join(repos.base, "outside.md"), "../Artefacts/spec.md", ".obsidian/a.md", "notes.txt", "Absente.md", "Lien/b.md"]) {
        await request(ctx.app).get("/v1/life/notes/one").query({ path }).expect(404);
      }
    });

    it("stages only markdown files", async () => {
      writeFileSync(join(lifeDir(), "secret.txt"), "token");
      await create("Courses");
      await ctx.vaultSync.tick();
      expect(git(repos.dir, "status", "--porcelain")).toBe("?? LifeOS/secret.txt");
      expect(originFiles()).toEqual(["LifeOS/Accueil.md", "LifeOS/Courses.md"]);
    });
  });

  describe("Areas and projects in the vault", () => {
    beforeEach(async () => {
      await setVault();
    });

    it("moves an Area's folder when it is renamed, and a project's when it changes Area", async () => {
      // Arrange
      const aria = await addArea("Aria");
      const maison = await addArea("Maison");
      const project = await addProject(aria.id, "Jardin");
      await create("Vision", { kind: "area", id: aria.id });
      await create("Semis", { kind: "project", id: project.id });

      // Act
      await request(ctx.app).put(`/v1/life/areas/${String(aria.id)}`).send({ name: "Aria Apps", color: "id-3" }).expect(200);
      await request(ctx.app).put(`/v1/life/projects/${String(project.id)}`).send({ areaId: maison.id, name: "Potager", description: "", dueDate: null }).expect(200);

      // Assert
      const notes = notesResponseSchema.parse((await request(ctx.app).get("/v1/life/notes").expect(200)).body).notes;
      expect(notes.map((n) => [n.path, n.filing]).sort()).toEqual([
        ["Accueil.md", null],
        ["Areas/Aria Apps/Vision.md", { kind: "area", id: aria.id }],
        ["Areas/Maison/Potager/Semis.md", { kind: "project", id: project.id }],
      ]);
      expect(git(repos.dir, "status", "--porcelain")).toBe("");
    });

    it("refuses a rename onto a folder that already exists, the Area unchanged", async () => {
      const aria = await addArea("Aria");
      await create("Vision", { kind: "area", id: aria.id });
      mkdirSync(join(lifeDir(), "Areas", "Maison"), { recursive: true });
      writeFileSync(join(lifeDir(), "Areas", "Maison", "Autre.md"), "x");
      const res = await request(ctx.app).put(`/v1/life/areas/${String(aria.id)}`).send({ name: "Maison", color: "id-3" });
      expect([res.status, (res.body as ProblemDetails).code]).toEqual([409, "folder_exists"]);
      expect((await request(ctx.app).get("/v1/life").expect(200)).body).toMatchObject({ areas: [{ name: "Aria" }] });
    });

    it("moves a deleted project's notes to LifeOS, never over a note LifeOS holds", async () => {
      // Arrange
      const area = await addArea("Maison");
      const project = await addProject(area.id, "Salle de bain");
      await create("Devis", { kind: "project", id: project.id });
      mkdirSync(join(lifeDir(), "Areas", "Maison", "Salle de bain"), { recursive: true });
      writeFileSync(join(lifeDir(), "Areas", "Maison", "Salle de bain", "Accueil.md"), "the project's own");

      // Act
      await request(ctx.app).delete(`/v1/life/projects/${String(project.id)}`).expect(204);

      // Assert
      expect(readFileSync(join(lifeDir(), "Devis.md"), "utf8")).toBe("");
      expect(readFileSync(join(lifeDir(), "Accueil.md"), "utf8")).toBe("Bienvenue\n");
      expect(readFileSync(join(lifeDir(), "Areas", "Maison", "Salle de bain", "Accueil.md"), "utf8")).toBe("the project's own");
    });

    it("moves a deleted Area's notes to LifeOS and removes its empty folder", async () => {
      const area = await addArea("Santé");
      await create("Mutuelle", { kind: "area", id: area.id });
      await request(ctx.app).delete(`/v1/life/areas/${String(area.id)}`).expect(204);
      expect([existsSync(join(lifeDir(), "Mutuelle.md")), existsSync(join(lifeDir(), "Areas", "Santé"))]).toEqual([true, false]);
      expect(git(repos.dir, "status", "--porcelain")).toBe("");
    });
  });

  describe("the sync", () => {
    beforeEach(async () => {
      await setVault();
    });

    it("commits the notes changed outside Selo Ops, takes GitHub's changes and pushes", async () => {
      // Arrange
      ctx.clock.set("2026-06-10T08:00:00.000Z");
      writeFileSync(join(lifeDir(), "Obsidian.md"), "écrite ailleurs");
      const other = repos.clone("other");
      writeFileSync(join(other, "LifeOS", "Téléphone.md"), "écrite sur le téléphone");
      git(other, "add", "LifeOS/Téléphone.md");
      git(other, "commit", "-q", "-m", "phone");
      git(other, "push", "-q", "origin", "HEAD");

      // Act
      await ctx.vaultSync.tick();

      // Assert
      expect(originFiles()).toEqual(["LifeOS/Accueil.md", "LifeOS/Obsidian.md", "LifeOS/Téléphone.md"]);
      expect(subjects()[0]).toBe("lifeos: notes changed outside Selo Ops");
      expect(await vaultState()).toEqual({ path: repos.dir, state: "saved", syncedAt: "2026-06-10T08:00:00.000Z", error: null });
    });

    it("commits a LifeOS note but never stages Artefacts, whose selo commits it still pushes", async () => {
      // Arrange: `project` BR-37, a detached project's selo home committed by selo, then a file of it left halfway.
      const home = join(repos.dir, "Artefacts", "ledger");
      mkdirSync(home, { recursive: true });
      writeFileSync(join(home, "selo.yaml"), "name: ledger\n");
      git(repos.dir, "add", "--", "Artefacts/ledger/selo.yaml");
      git(repos.dir, "commit", "-q", "-m", "chore(tooling): ledger");
      writeFileSync(join(home, "ideas.md"), "# Ideas\n");
      writeFileSync(join(lifeDir(), "Obsidian.md"), "écrite ailleurs");

      // Act
      await ctx.vaultSync.tick();

      // Assert
      expect(originFiles()).toEqual(["Artefacts/ledger/selo.yaml", "LifeOS/Accueil.md", "LifeOS/Obsidian.md"]);
      expect(git(repos.dir, "status", "--porcelain")).toBe("?? Artefacts/ledger/ideas.md");
    });

    it("leaves a staged Artefacts file staged and unpushed, its tick waiting, and commits Selo Ops' own notes alone", async () => {
      // Arrange: a selo landing's squash under way, its file staged in the vault.
      mkdirSync(join(repos.dir, "Artefacts", "ledger"), { recursive: true });
      writeFileSync(join(repos.dir, "Artefacts", "ledger", "x.md"), "# Landing\n");
      git(repos.dir, "add", "--", "Artefacts/ledger/x.md");
      writeFileSync(join(lifeDir(), "Obsidian.md"), "écrite ailleurs");

      // Act
      await ctx.vaultSync.tick();
      const note = await create("Courses");

      // Assert
      expect(originFiles()).not.toContain("Artefacts/ledger/x.md");
      expect(git(repos.dir, "show", "--name-only", "--format=", "HEAD").split("\n")).toEqual(["LifeOS/Courses.md", "LifeOS/Obsidian.md"]);
      expect(note.title).toBe("Courses");
      expect(git(repos.dir, "diff", "--cached", "--name-only").trim()).toBe("Artefacts/ledger/x.md");
    });

    it("pauses on a conflict with GitHub: rebase aborted, nothing forced, the local commit kept", async () => {
      // Arrange
      const note = await create("Courses");
      await ctx.vaultSync.tick();
      const other = repos.clone("other");
      writeFileSync(join(other, "LifeOS", "Courses.md"), "du téléphone");
      git(other, "commit", "-q", "-am", "phone");
      git(other, "push", "-q", "origin", "HEAD");
      const remoteHead = git(repos.origin, "rev-parse", "main");
      await save(note.path, { version: note.version, text: "de Selo" }).expect(200);

      // Act
      await ctx.vaultSync.tick();

      // Assert
      expect(await vaultState()).toMatchObject({ state: "conflict" });
      expect(git(repos.origin, "rev-parse", "main")).toBe(remoteHead);
      expect(existsSync(join(repos.dir, ".git", "rebase-merge")) || existsSync(join(repos.dir, ".git", "rebase-apply"))).toBe(false);
      expect([subjects()[0], readFileSync(join(lifeDir(), "Courses.md"), "utf8")]).toEqual(["lifeos: save Courses", "de Selo"]);
    });

    it("says the sync failed when git refuses the commit, nothing pushed, and so does a note's commit refused then", async () => {
      // Arrange: a pre-commit hook refusing every commit.
      mkdirSync(join(repos.dir, "refuse"));
      writeFileSync(join(repos.dir, "refuse", "pre-commit"), "#!/bin/sh\nexit 1\n");
      git(repos.dir, "config", "core.hooksPath", "refuse");
      writeFileSync(join(lifeDir(), "Obsidian.md"), "écrite ailleurs");

      // Act
      await ctx.vaultSync.tick();

      // Assert
      expect((await vaultState()).state).toBe("failed");
      expect(originFiles()).toEqual(["LifeOS/Accueil.md"]);
      // The sync's state set back by hand, so that only the note's commit can say it failed again.
      await createAppSettingsRepository(ctx.db).write("lifeVaultSync", { state: "saved", at: null, error: null });
      await create("Courses");
      expect((await vaultState()).state).toBe("failed");
    });

    it("says the push failed when GitHub cannot be reached", async () => {
      renameSync(repos.origin, `${repos.origin}-gone`);
      await create("Courses");
      await ctx.vaultSync.tick();
      const state = await vaultState();
      expect(state.state).toBe("failed");
      expect(state.error).not.toBe("");
    });
  });
});
