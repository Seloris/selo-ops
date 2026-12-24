import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTrustFile } from "../../src/features/trust/trust.file.js";
import type { AppError } from "../../src/shared/errors.js";

// `project` BR-65, BR-66: always on a temporary file.
const ROOT = "C:/code/app";

describe("createTrustFile", () => {
  let dir: string;
  let file: string;
  const lockWait = { intervalMs: 5, attempts: 3 };
  const write = (content: unknown) => writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content, null, 2));
  const read = (): unknown => JSON.parse(readFileSync(file, "utf8"));
  const refusal = (run: Promise<void>) => run.then(() => "none", (error: unknown) => (error as AppError).code);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "selo-ops-trust-file-"));
    file = join(dir, ".claude.json");
  });

  it("reads a folder's own mark alone, spelt exactly", () => {
    // Arrange
    write({ projects: { "C:/code": { hasTrustDialogAccepted: true }, [ROOT]: { hasTrustDialogAccepted: false }, "C:/code/yes": { hasTrustDialogAccepted: true }, "C:/code/text": { hasTrustDialogAccepted: "true" }, "C:/code/null": null } });
    const trust = createTrustFile(file);

    // Act
    const answers = [[ROOT], ["C:/code/yes"], ["c:/code/yes"], ["C:\\code\\yes"], ["C:/code/absent"], ["C:/code/text"], ["C:/code/null"], ["constructor"], [ROOT, "C:/code/yes"]].map((folders) => trust.isTrusted(folders));

    // Assert
    expect(answers).toEqual([false, true, false, false, false, false, false, false, true]);
  });

  it.each([["a missing file", null], ["a broken one", "{ projects"], ["a list", []], ["projects of another shape", { projects: [] }], ["an empty file", ""]])("cannot say on %s", (_name, content) => {
    // Arrange
    if (content !== null) write(content);

    // Act, Assert
    expect(createTrustFile(file).isTrusted([ROOT])).toBeNull();
  });

  it("changes that one mark, everything else kept, its lock and temporary file gone", async () => {
    // Arrange
    const before = { numStartups: 12, "__proto__x": 1, oauthAccount: { emailAddress: "é@example.com" }, projects: { [ROOT]: { allowedTools: ["Bash(ls:*)"], hasTrustDialogAccepted: false, history: [{ display: "ça" }] }, "C:/other": { hasTrustDialogAccepted: false } }, tipsHistory: { a: 1 } };
    write(before);

    // Act
    await createTrustFile(file).trust(ROOT);

    // Assert
    expect(read()).toEqual({ ...before, projects: { ...before.projects, [ROOT]: { ...before.projects[ROOT], hasTrustDialogAccepted: true } } });
    expect(Object.keys(read() as object)).toEqual(Object.keys(before));
    expect(readdirSync(dir)).toEqual([".claude.json"]);
  });

  it.each([["no entry", { projects: { "C:/other": {} } }], ["no projects", { numStartups: 1 }]])("adds the mark with %s", async (_name, content) => {
    // Arrange
    write(content);

    // Act
    await createTrustFile(file).trust(ROOT);

    // Assert
    expect(read()).toEqual({ ...content, projects: { ...("projects" in content ? content.projects : {}), [ROOT]: { hasTrustDialogAccepted: true } } });
  });

  it("writes nothing on a folder trusted already", async () => {
    // Arrange
    const text = `{"projects":{"${ROOT}":{"hasTrustDialogAccepted":true}}}`;
    write(text);

    // Act
    await createTrustFile(file).trust(ROOT);

    // Assert
    expect(readFileSync(file, "utf8")).toBe(text);
  });

  it("leaves a missing file missing", async () => {
    // Act
    const code = await refusal(createTrustFile(file, { lockWait }).trust(ROOT));

    // Assert
    expect(code).toBe("trust_config_missing");
    expect(readdirSync(dir)).toEqual([]);
  });

  it.each([["a broken file", "{ projects"], ["projects of another shape", '{"projects":[]}'], ["an entry of another shape", `{"projects":{"${ROOT}":"yes"}}`], ["bytes that are no UTF-8", Buffer.from([0x7b, 0x22, 0xe9, 0x22, 0x3a, 0x31, 0x7d])]])("leaves %s as it is", async (_name, content) => {
    // Arrange
    writeFileSync(file, content);

    // Act
    const code = await refusal(createTrustFile(file, { lockWait }).trust(ROOT));

    // Assert
    expect(code).toBe("trust_config_unreadable");
    expect(readFileSync(file)).toEqual(Buffer.from(content));
    expect(readdirSync(dir)).toEqual([".claude.json"]);
  });

  it("gives up on a lock held, which it never breaks", async () => {
    // Arrange
    write({ projects: {} });
    mkdirSync(`${file}.lock`);

    // Act
    const code = await refusal(createTrustFile(file, { lockWait }).trust(ROOT));

    // Assert
    expect(code).toBe("trust_config_busy");
    expect(read()).toEqual({ projects: {} });
    expect(existsSync(`${file}.lock`)).toBe(true);
  });

  it("keeps what the lock's holder wrote, once it is released", async () => {
    // Arrange
    write({ projects: {} });
    mkdirSync(`${file}.lock`);

    // Act
    const trusting = createTrustFile(file).trust(ROOT);
    write({ numStartups: 2, projects: { "C:/other": { hasTrustDialogAccepted: true } } });
    rmSync(`${file}.lock`, { recursive: true });
    await trusting;

    // Assert
    expect(read()).toEqual({ numStartups: 2, projects: { "C:/other": { hasTrustDialogAccepted: true }, [ROOT]: { hasTrustDialogAccepted: true } } });
  });

  it("keeps a write another program makes under the lock, between its own read and write", async () => {
    // Arrange
    write({ numStartups: 1, projects: {} });
    let writes = 0;
    const writeTemp: typeof writeFileSync = (path, data, options) => {
      writes += 1;
      writeFileSync(path, data, options);
      if (writes === 1) write({ numStartups: 2, projects: { "C:/other": {} } });
    };

    // Act
    await createTrustFile(file, { writeTemp }).trust(ROOT);

    // Assert
    expect(writes).toBe(2);
    expect(read()).toEqual({ numStartups: 2, projects: { "C:/other": {}, [ROOT]: { hasTrustDialogAccepted: true } } });
  });

  it("says so when the file never takes the mark, leaving no temporary file nor lock", async () => {
    // Arrange
    write({ projects: {} });
    const writeTemp: typeof writeFileSync = () => {
      throw new Error("ENOSPC");
    };

    // Act
    const code = await refusal(createTrustFile(file, { writeTemp }).trust(ROOT));

    // Assert
    expect(code).toBe("trust_not_recorded");
    expect(read()).toEqual({ projects: {} });
    expect(readdirSync(dir)).toEqual([".claude.json"]);
  });

  it("holds the trust as given when the lock cannot be removed", async () => {
    // Arrange
    write({ projects: {} });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const removeLock: typeof rmSync = () => {
      throw Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" });
    };

    // Act
    await createTrustFile(file, { removeLock }).trust(ROOT);

    // Assert
    expect(read()).toEqual({ projects: { [ROOT]: { hasTrustDialogAccepted: true } } });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("not removed"), "EPERM: operation not permitted");
    warn.mockRestore();
  });

  it("records two folders trusted at once", async () => {
    // Arrange
    write({ projects: {} });
    const trust = createTrustFile(file);

    // Act
    await Promise.all([trust.trust(ROOT), trust.trust("C:/code/two")]);

    // Assert
    expect(read()).toEqual({ projects: { [ROOT]: { hasTrustDialogAccepted: true }, "C:/code/two": { hasTrustDialogAccepted: true } } });
  });
});
