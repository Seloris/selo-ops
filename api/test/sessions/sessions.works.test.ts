import { describe, expect, it } from "vitest";
import { withEntries, withMerged } from "../../src/features/sessions/sessions.works.js";
import { buildRun, buildSessionFile } from "../factories.js";

// `session` BR-117: the work each session registered, kept once its entry is gone.

const ROOT = "C:/code/ledger-api";
const TREE = `${ROOT}/.claude/worktrees/tags`;
const entry = (sha = "aaaaaaa1", subject = "feat(home): tags") => ({ path: TREE, sha, subject, workSha: null });
const file = (sessionId: string, root = TREE, sha?: string, writtenAt = "2026-01-01T10:00:00.000Z") =>
  buildSessionFile({ sessionId, root, repo: `${ROOT}/.git`, writtenAt, current: buildRun({ phase: "job-done", commits: sha === undefined ? [] : [{ sha, subject: "feat(home): tags" }] }) });
const none = () => false;
const work = (sha: string, subject = "feat(home): tags") => ({ path: TREE, sha, subject });

describe("the works registered", () => {
  it("records an entry on the session that committed it, else on the last one of its worktree", () => {
    const files = [file("s-old", TREE, undefined, "2026-01-01T09:00:00.000Z"), file("s-new"), file("s-made", TREE, "aaaaaaa1", "2026-01-01T08:00:00.000Z"), file("s-base", ROOT)];
    expect(withEntries({}, [entry()], files, none, none)).toEqual({ "s-made": work("aaaaaaa1") });
    expect(withEntries({}, [entry("bbbbbbb2")], files, none, none)).toEqual({ "s-new": work("bbbbbbb2") });
  });

  it("follows the new commit of the same work, on the session that fixed it too, and keeps one whose entry is gone", () => {
    const files = [file("s-1", TREE, "aaaaaaa1"), file("s-fix", ROOT, "bbbbbbb2")];
    const first = withEntries({}, [entry()], files, none, none);
    const fixed = withEntries(first, [entry("bbbbbbb2")], files, none, none);
    expect(fixed).toEqual({ "s-1": work("bbbbbbb2"), "s-fix": work("bbbbbbb2") });
    expect(withEntries(fixed, [], files, none, none)).toEqual(fixed);
  });

  it("leaves another work of a worktree of the same name, and a landing session that resynced one", () => {
    const files = [file("s-1", TREE, "aaaaaaa1"), file("s-2", TREE, "ccccccc3"), file("l-1", ROOT, "ccccccc3")];
    const next = withEntries({ "s-1": work("aaaaaaa1") }, [entry("ccccccc3", "feat(home): colours")], files, (id) => id === "l-1", none);
    expect(next).toEqual({ "s-1": work("aaaaaaa1"), "s-2": work("ccccccc3", "feat(home): colours") });
  });

  it("records an entry no session committed on the ticket's session first, and on none once a session holds that work", () => {
    const files = [file("s-ticket", TREE, undefined, "2026-01-01T08:00:00.000Z"), file("s-last")];
    const first = withEntries({}, [entry()], files, none, (id) => id === "s-ticket");
    expect(first).toEqual({ "s-ticket": work("aaaaaaa1") });
    expect(withEntries(first, [entry("bbbbbbb2")], files, none, none)).toEqual({ "s-ticket": work("bbbbbbb2") });
  });

  it("marks a work merged, until its session registers another one", () => {
    const files = [file("s-1", TREE, "ccccccc3")];
    const merged = withMerged({ "s-1": work("aaaaaaa1") }, ["s-1", "s-gone"]);
    expect(merged).toEqual({ "s-1": { ...work("aaaaaaa1"), isMerged: true } });
    expect(withEntries(merged, [entry("ccccccc3")], files, none, none)).toEqual({ "s-1": work("ccccccc3") });
  });
});
