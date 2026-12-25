import { describe, expect, it } from "vitest";
import { ActionFailure, InstanceFailure } from "../data/actionFailure.ts";
import type { InstanceWait } from "../data/sessionView.ts";
import { handOverErrorText, handOverOf, instanceLeadText, instanceWaitText } from "./instanceText.ts";

const NOW = Date.parse("2026-12-24T10:00:00.000Z");
type Holder = NonNullable<InstanceWait["holder"]>;
const holder = (rest: Partial<Holder> = {}): Holder => ({ kind: "branch", sessionId: null, branch: "claude/menus", ticketId: 12, since: "2026-12-24T09:48:00.000Z", ...rest });
const wait = (held: Holder | null, rest: Partial<InstanceWait> = {}): InstanceWait => ({ rank: 1, since: "2026-12-24T09:50:00.000Z", isForPerson: true, holder: held, ...rest });
const titleOf = (id: string) => (id === "tester" ? "Page des menus" : null);
const branch = holder();
const untracked = holder({ ticketId: null });
const test = holder({ kind: "session", sessionId: "tester", branch: null, ticketId: null });
const unknownTest = holder({ kind: "session", sessionId: "gone", branch: null, ticketId: null });
const app = holder({ kind: "app", ticketId: null });
const foreign = holder({ kind: "foreign", branch: null, ticketId: null, since: null });

describe("who holds the instance (sessions-live FR-256)", () => {
  it.each([
    [branch, "#12 claude/menus en test"],
    [untracked, "claude/menus en test"],
    [test, "test navigateur de Page des menus"],
    [unknownTest, "test navigateur d’une autre session"],
    [app, "l’app de claude/menus"],
    [holder({ kind: "app", branch: null, ticketId: null }), "l’app d’un autre checkout"],
    [foreign, "un programme lancé hors de selo"],
    [null, "son tour arrive"],
  ])("names each kind of holder (%#)", (held, text) => {
    expect(instanceWaitText(wait(held), titleOf)).toBe(text);
  });

  it("gives its place from the second one on", () => {
    expect(instanceWaitText(wait(branch, { rank: 2 }), titleOf)).toBe("#12 claude/menus en test · 2e dans la file");
    expect(instanceWaitText(wait(branch, { rank: 3 }), titleOf)).toContain("3e dans la file");
  });
});

describe("the dock (sessions-live FR-257)", () => {
  it("leads with the project, who holds it and since when", () => {
    expect(instanceLeadText(wait(branch), "Kiosque", titleOf, NOW)).toBe("L’instance de Kiosque est prise par #12 claude/menus en test depuis 12 min");
    expect(instanceLeadText(wait(test), "Kiosque", titleOf, NOW)).toBe("L’instance de Kiosque est prise par le test navigateur de Page des menus depuis 12 min");
    expect(instanceLeadText(wait(foreign), "Kiosque", titleOf, NOW)).toBe("L’instance de Kiosque est prise par un programme lancé hors de selo");
    expect(instanceLeadText(wait(null), "Kiosque", titleOf, NOW)).toContain("se libère");
  });

  it("offers the hand-over, or the first place alone behind a browser test, once", () => {
    for (const held of [branch, app, foreign]) expect(handOverOf(wait(held, { rank: 2 }))).toEqual({ label: "Tu peux prendre la main", hint: "Son app s’arrête, puis redémarre une fois le test fini.", blocked: null });
    expect(handOverOf(wait(test, { rank: 2 }))).toEqual({ label: "Passer en premier", hint: null, blocked: null });
    expect(handOverOf(wait(test))?.blocked).not.toBeNull();
    expect(handOverOf(wait(null))).toBeNull();
  });
});

describe("a refusal (sessions-live FR-257)", () => {
  const refusal = (code: string, rest = {}) => handOverErrorText(new InstanceFailure({ code, detail: "raw detail", ...rest }));

  it("words each code, never the raw detail", () => {
    const codes = ["pid_changed", "not_waiting", "session_not_resumable", "cli_launch_off", "quota_near", "instance_not_given_here"];
    const texts = codes.map((code) => refusal(code));
    expect(new Set(texts).size).toBe(codes.length);
    for (const text of texts) expect(text).not.toContain("raw detail");
  });

  it("names the program Selo Ops cannot place, and the plugin's own reason", () => {
    expect(refusal("port_held", { held: { port: 5100, program: "node.exe", pid: 42 } })).toContain("5100 est pris par node.exe (pid 42)");
    expect(refusal("port_held", { held: { port: 5100, program: null, pid: null } })).toContain("? (pid ?)");
    expect(refusal("instance_not_lent")).toBe("L’instance n’a pas pu être donnée : raw detail");
  });

  it("keeps an unknown code's detail, and any other error's message", () => {
    expect(refusal("other")).toBe("raw detail");
    expect(handOverErrorText(new ActionFailure(null, "Failed to fetch"))).toBe("Failed to fetch");
    expect(handOverErrorText(new Error(""))).not.toBe("");
  });
});
