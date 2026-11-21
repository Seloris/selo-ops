import { describe, expect, it } from "vitest";
import { factsOfWork, recapCardOf, workOfSession, type RecapFacts, type Work } from "./recapCard.ts";
import type { LandingEntry } from "./workbenchView.ts";

const file = (added: number | null, removed: number | null) => ({ file: "a.ts", status: "M" as const, added, removed, diff: "", isCut: false });
const facts = (over: Partial<RecapFacts> = {}): RecapFacts => ({
  changelog: ["Added — A page."],
  recap: "Page added.",
  files: [file(40, 9), file(1, 0), file(null, null)],
  pr: { sha: "abc" },
  devId: "dev",
  landingId: "land",
  ...over,
});
const entry = (over: Partial<LandingEntry>) => ({ worktree: "w", sha: "s1", changelog: "Added — Open.", sessionId: null, ...over }) as LandingEntry;
const link = (entry: string, sha: string | null, sessionId: string | null) => ({ entry, sha, subject: null, sessionId, at: null });

describe("recapCardOf", () => {
  it("gives every piece known, the counts summed with a binary file counted but not its lines", () => {
    expect(recapCardOf(facts(), "pr")).toEqual({
      changelog: ["Added — A page."],
      recap: "Page added.",
      counts: { files: 3, added: 41, removed: 9 },
      pr: null,
      devId: "dev",
      landingId: "land",
    });
  });

  it("gives a French entry as written, beside an English one", () => {
    const changelog = ["Corrigé — La page s'ouvre.", "Added — A page."];
    expect(recapCardOf(facts({ changelog }), "pr")?.changelog).toEqual(changelog);
  });

  it("leaves out each piece not known, files gone included", () => {
    const card = recapCardOf(facts({ changelog: [], recap: null, files: null }), { sessionId: "dev" });
    expect(card).toEqual({ changelog: [], recap: null, counts: null, pr: { sha: "abc" }, devId: null, landingId: "land" });
    expect(recapCardOf(facts({ recap: "  ", files: undefined }), "pr")?.recap).toBeNull();
  });

  it("leaves out the link to where the card sits", () => {
    expect(recapCardOf(facts(), "pr")?.pr).toBeNull();
    expect(recapCardOf(facts(), { sessionId: "dev" })?.devId).toBeNull();
    expect(recapCardOf(facts(), { sessionId: "land" })).toMatchObject({ devId: "dev", landingId: null, pr: { sha: "abc" } });
  });

  it("gives no card when nothing is known", () => {
    expect(recapCardOf(facts({ changelog: [], recap: null, files: null, pr: null, devId: null, landingId: null }), "pr")).toBeNull();
    expect(recapCardOf(facts({ changelog: [], recap: null, files: null, pr: null, devId: "dev", landingId: null }), { sessionId: "dev" })).toBeNull();
  });
});

describe("factsOfWork", () => {
  const developer = { recap: "Page added.", landedBy: "land" };
  const landed: Work = { kind: "landed", sha: "c2", entries: ["Added — New."], devId: "dev" };

  it("maps an open entry and a landed PR, the given landing session first", () => {
    const open: Work = { kind: "open", entry: entry({ worktree: "w", sessionId: "dev" }), devId: "dev" };
    expect(factsOfWork(open, open, developer, null)).toEqual({ changelog: ["Added — Open."], recap: "Page added.", files: null, pr: { entry: "w" }, devId: "dev", landingId: "land" });
    expect(factsOfWork(landed, landed, developer, undefined, "self")).toMatchObject({ changelog: ["Added — New."], pr: { sha: "c2" }, landingId: "self" });
  });

  it("gives the developer's recap only when the work is its newest", () => {
    expect(factsOfWork(landed, { ...landed, sha: "c3" }, developer, null).recap).toBeNull();
    expect(factsOfWork(landed, null, developer, null).recap).toBeNull();
    expect(factsOfWork(landed, landed, undefined, null)).toMatchObject({ recap: null, landingId: null });
  });
});

describe("workOfSession", () => {
  const dev = { id: "dev", isLanding: false, landingOf: null };

  it("finds a developer's open landing entry by its session first", () => {
    const open = entry({ sessionId: "dev" });
    expect(workOfSession(dev, [entry({ sessionId: "other" }), open], [link("Added — Old.", "c1", "dev")])).toEqual({ kind: "open", entry: open, devId: "dev" });
  });

  it("else its newest changelog link, with every entry of that commit", () => {
    const links = [link("Added — Other.", "c0", "other"), link("Added — New.", "c2", "dev"), link("Fixed — New too.", "c2", null), link("Added — Old.", "c1", "dev")];
    expect(workOfSession(dev, [], links)).toEqual({ kind: "landed", sha: "c2", entries: ["Added — New.", "Fixed — New too."], devId: "dev" });
    expect(workOfSession(dev, [], [link("Added — Unlanded.", null, "dev")])).toBeNull();
  });

  it("finds a landing session's work through the session it lands", () => {
    expect(workOfSession({ id: "land", isLanding: true, landingOf: "dev" }, [], [link("Added — New.", "c2", "dev")])).toMatchObject({ kind: "landed", sha: "c2", devId: "dev" });
    expect(workOfSession({ id: "land", isLanding: true, landingOf: null }, [entry({ sessionId: "land" })], [])).toBeNull();
  });

  it("gathers a commit's French and English entries alike", () => {
    const links = [link("Modifié — Nouveau.", "c2", "dev"), link("Fixed — Old wording.", "c2", null)];
    expect(workOfSession(dev, [], links)).toEqual({ kind: "landed", sha: "c2", entries: ["Modifié — Nouveau.", "Fixed — Old wording."], devId: "dev" });
  });

  it("gives none for a session tied to no work", () => {
    expect(workOfSession(dev, [entry({ sessionId: "other" })], [link("Added — Other.", "c0", "other")])).toBeNull();
  });
});
