import { describe, expect, it } from "vitest";
import { holdsSheets } from "../../src/features/sessions/sessions.orchestrators.js";
import { doTouchesMeet, isKnownTouch, sheetPartsOf } from "../../src/features/sessions/sessions.sheets.js";
import type { SessionRow as Session } from "../../src/features/sessions/sessions.schema.js";

const HOME = sheetPartsOf("# Home\r\n\r\n## New session\r\n\r\n- **FR-01** — One, not `todo` BR-07.\r\n\r\n## Détail & co\r\n- **FR-02** — Two.\r\n- **BR-03** — Three.\r\n\r\nRetired: FR-04\r\n");
const partsOf = (sheet: string) => (sheet === "home" ? HOME : null);

describe("a sheet's parts (`session` BR-78)", () => {
  it("reads its zones as slugs and each FR's and BR's zone", () => {
    expect([...HOME.zones]).toEqual(["new-session", "detail-co"]);
    expect([...HOME.zoneOf]).toEqual([["FR-01", "new-session"], ["FR-02", "detail-co"], ["BR-03", "detail-co"]]);
  });

  it.each([
    ["home", true],
    ["a-new-page", true],
    ["home#new-session", true],
    ["home#BR-03", true],
    ["home#FR-04", false],
    ["home#header", false],
    ["a-new-page#header", false],
  ])("knows %s: %s", (touch, isKnown) => {
    expect(isKnownTouch(touch, partsOf)).toBe(isKnown);
  });

  it.each([
    ["home", "home", true],
    ["home", "home#FR-01", true],
    ["home#new-session", "home#new-session", true],
    ["home#new-session", "home#FR-01", true],
    ["home#FR-01", "home#FR-01", true],
    ["home#new-session", "home#FR-02", false],
    ["home#new-session", "home#detail-co", false],
    ["home#FR-02", "home#BR-03", false],
    ["home", "stats", false],
    ["home#FR-01", "stats#FR-01", false],
  ])("%s and %s meet: %s", (a, b, doMeet) => {
    expect([doTouchesMeet([a], [b], partsOf), doTouchesMeet(["other", b], [a], partsOf)]).toEqual([doMeet, doMeet]);
  });
});

// The twelve launches that waited over 10 minutes from 2026-12-20 to 2026-12-23: the sheets of the work each waited behind,
// then its own. Each waited until that work had landed.
const WAITS: [holder: string[], held: string[]][] = [
  [["sessions-live"], ["session", "sessions-live", "ticket"]],
  [["settings", "projects"], ["project", "projects"]],
  [["settings", "projects"], ["settings"]],
  [["sessions-live"], ["sessions-live"]],
  [["sessions-live"], ["sessions-live"]],
  [["sessions-live"], ["sessions-live"]],
  [["sessions-live"], ["sessions-live"]],
  [["workbench", "dev-agent", "session", "settings"], ["session", "sessions-live"]],
  [["sessions-live"], ["sessions-live"]],
  [["sessions-live"], ["session", "sessions-live"]],
  [["workbench", "project", "settings"], ["workbench"]],
  [["sessions-live", "session"], ["session", "sessions-live"]],
];

describe("holdsSheets", () => {
  const ENTRY = { sha: "a1b2c3d", status: "ready" } as NonNullable<Session["landingEntry"]>;
  const holder = (over: Partial<Session> = {}) => ({ isArchived: false, state: "working" as const, runId: "r1", landingEntry: null, ...over });

  it.each(WAITS)("a work on %j holds one on %j while at work, and no longer once « Prêt » or « Échec »", (sheets, held) => {
    expect(doTouchesMeet(sheets, held, partsOf)).toBe(true);
    expect(holdsSheets(holder())).toBe(true);
    expect(holdsSheets(holder({ state: "job-done", landingEntry: ENTRY }))).toBe(false);
    expect(holdsSheets(holder({ state: "turn-ended", landingEntry: { ...ENTRY, status: "failed" } }))).toBe(false);
  });

  it("holds again on a later run than the one registered, only while that run works or waits on the person", () => {
    const registered = { sha: "a1b2c3d", runId: "r1" };
    const correcting = holder({ runId: "r2", landingEntry: ENTRY });
    expect(holdsSheets(correcting, registered)).toBe(true);
    for (const state of ["awaiting-answer", "awaiting-permission", "awaiting-commit"] as const) expect(holdsSheets({ ...correcting, state }, registered)).toBe(true);
    expect(holdsSheets({ ...correcting, state: "turn-ended" }, registered)).toBe(false);
    expect(holdsSheets({ ...correcting, state: "turn-ended", landingEntry: null }, registered)).toBe(false);
    expect(holdsSheets({ ...correcting, state: "job-done" }, registered)).toBe(false);
    expect(holdsSheets({ ...correcting, isArchived: true }, registered)).toBe(false);
    expect(holdsSheets({ ...correcting, landingEntry: { ...ENTRY, sha: "b2c3d4e" } }, registered)).toBe(false);
  });

  it("holds none once its registered work landed, its turn ended with no footer", () => {
    expect(holdsSheets(holder({ state: "turn-ended" }), { sha: "a1b2c3d", runId: "r1" })).toBe(false);
  });
});
