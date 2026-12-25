import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { uptime } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BUG_MONITOR_ROOT } from "../setup.js";
import { ctx, git, head, landings, later, pathOf, post, problemOf, root, session, take, ticket, underTest, useTestQueue, validated, work, write } from "./projects.testqueue.fixture.js";

// `project` BR-78, `workbench` FR-78, FR-85: « File de test » on a project with one instance of its app. The Selo Ops the plugin
// asks is a stub that runs and resumes nobody.
const seloOps = createServer((_req, res) => res.end('{"canResume":false}'));
await new Promise<void>((done) => seloOps.listen(0, "127.0.0.1", done));
describe("a branch under test and the project's one instance", { timeout: 90_000 }, () => {
  useTestQueue({ apiUrl: `http://127.0.0.1:${String((seloOps.address() as AddressInfo).port)}` });
  afterAll(() => {
    seloOps.close();
  });

  const since = "2026-11-23T09:00:00.000Z";
  const place = (sessionId: string, name: string) => ({ kind: "session", sessionId, root: pathOf(name), since });
  const turn = { sessionId: "s-other", root: "C:/x", since: "2026-11-23T10:00:00.000Z", given: "claim" };
  const record = () => JSON.parse(readFileSync(join(root, ".git/selo/instance.json"), "utf8")) as { turn: object | null; tested: object | null; loan: object | null; places: object[] };
  const seedRecord = (values: object) => {
    mkdirSync(join(root, ".git/selo"), { recursive: true });
    writeFileSync(join(root, ".git/selo/instance.json"), JSON.stringify({ v: 1, turn: null, tested: null, loan: null, places: [], ...values }));
  };
  const lent = (values: object = {}) => ({ from: { kind: "branch", branch: "wt-tags", root, since }, to: "s-other", by: "selo-ops", since, servers: [], ...values });

  beforeEach(async () => {
    ctx.code.repo(BUG_MONITOR_ROOT);
    write("selo.yaml", "name: ledger\nfixed_ports: true\ncomponents:\n  - {name: srv, path: srv, port: 47391}\n");
    write("srv/CLAUDE.md", "```component\nkind: api\ncommands:\n  build: b\n  serve: node server.mjs\n```\n");
    git(root, "add", "selo.yaml", "srv/CLAUDE.md");
    git(root, "commit", "-q", "-m", "chore: selo");
    ctx.servers.manifest(root, { fixedPorts: true, services: [], components: [{ name: "srv", path: "srv", port: 47391, serve: "node server.mjs", reloads: false, services: [], kind: "api", needs: [] }] });
    await work("tags");
    await session("s-other", pathOf("other"), "working");
  });

  it("counts its pass at once when it has the instance", async () => {
    // Act
    const taken = await take("tags");

    // Assert
    expect(taken).toMatchObject({ state: "testing", passes: 1, instance: null, restartFailure: null });
    expect(record().tested).toMatchObject({ branch: "wt-tags" });
  });

  it("waits behind a browser test, updated but neither counted nor validated, until its turn", async () => {
    // Arrange
    seedRecord({ turn });

    // Act
    const taken = await take("tags");
    const refusal = problemOf(await post("tags", "validate").expect(409));
    await later();
    const waiting = await underTest();
    seedRecord({ ...record(), turn: null });
    await ctx.instanceQueue.tick();
    await later();
    const had = await underTest();
    await later();

    // Assert
    expect(taken).toMatchObject({ state: "testing", passes: 0, instance: { state: "waiting", rank: 1, sessionId: null, sessionTitle: null } });
    expect(refusal.code).toBe("instance_waited");
    expect(waiting).toMatchObject({ passes: 0, instance: { state: "waiting" } });
    expect(had).toMatchObject({ passes: 1, instance: null });
    expect(await underTest()).toMatchObject({ passes: 1 });
    expect((await validated("tags")).state).toBe("merging");
  });

  it("leaves its place when it is abandoned", async () => {
    // Arrange
    seedRecord({ turn });
    await take("tags");

    // Act
    await post("tags", "abandon").expect(204);

    // Assert
    expect(head()).toBe("main");
    expect(record()).toMatchObject({ turn: { sessionId: "s-other" }, places: [] });
    expect((await landings()).testQueue?.abandoned).toEqual([]);
  });

  it("reads « prêtée » while its instance is lent, its test as it stood, not validated", async () => {
    // Arrange
    await take("tags");
    seedRecord({ turn, tested: { branch: "wt-tags", since }, loan: lent() });

    // Act
    const refusal = problemOf(await post("tags", "validate").expect(409));
    await later();
    const during = await underTest();
    seedRecord({ tested: { branch: "wt-tags", since } });
    await later();

    // Assert
    expect(refusal.code).toBe("instance_lent");
    expect(during).toMatchObject({ state: "testing", passes: 1, instance: { state: "lent", rank: null, sessionId: "s-other", sessionTitle: expect.any(String) as string } });
    expect(await underTest()).toMatchObject({ state: "testing", passes: 1, instance: null });
    expect((await validated("tags")).state).toBe("merging");
  });

  it("lists the sessions that wait, in order, each with its ticket and who holds the instance", async () => {
    // Arrange
    await work("export");
    await session("s-csv", pathOf("csv"), "turn-ended");
    ticket("csv");
    await take("tags");
    seedRecord({ tested: { branch: "wt-tags", since }, places: [place("s-csv", "csv"), place("s-export", "export")] });

    // Act
    const { testQueue } = await landings();

    // Assert
    expect(testQueue?.waiting).toMatchObject([
      { sessionId: "s-csv", title: "#4 Tags", ticketId: 4, wait: { rank: 1, since, isForPerson: true, holder: { kind: "branch", branch: "wt-tags", ticketId: null } } },
    ]);
  });

  it("says why its app did not start again, until it runs", async () => {
    // Arrange
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await take("tags");
    ctx.servers.answerStart(() => Promise.reject(new Error("srv ended before it answered")));
    seedRecord({ tested: { branch: "wt-tags", since }, loan: lent({ servers: [{ name: "srv", mode: "dev" }], returningSince: since }) });

    // Act
    await ctx.instanceQueue.tick();
    await vi.waitFor(() => expect(record().loan).toBeNull());
    const failed = await underTest();
    write(".git/selo/slots/0.json", JSON.stringify({ v: 2, slot: 0, root, pid: process.pid, boot: Date.now() - uptime() * 1000, startedAt: since, stoppedAt: null, components: [] }));

    // Assert
    expect(failed).toMatchObject({ instance: null, restartFailure: "srv ended before it answered" });
    expect(await underTest()).toMatchObject({ restartFailure: null });
  });
});
