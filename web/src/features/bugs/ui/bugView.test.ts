import { describe, expect, it } from "vitest";
import { sendAvailability, sendErrorText, statusColor, statusLabel, type Bug } from "./bugView.ts";

const bug = (overrides: Partial<Bug> = {}): Bug => ({
  id: "20261117-101500-1",
  status: "open",
  project: { name: "ledger-api", folder: "C:/code/ledger-api" },
  sessionId: "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214",
  title: "Le solde ignore les avoirs",
  description: "",
  evidence: "",
  fixPrompt: "",
  createdAt: "2026-11-17T10:15:00.000Z",
  updatedAt: "2026-11-17T10:15:00.000Z",
  ...overrides,
});
const on = { isBugMonitorOn: true, isCliLaunchOn: true };

describe("sendAvailability", () => {
  it("is ready for an open bug with a project, both switches on", () => {
    expect(sendAvailability(bug(), on)).toBe("ready");
  });

  it("hides the button for a bug that is not open", () => {
    for (const status of ["launched", "fixed", "dismissed"] as const) expect(sendAvailability(bug({ status }), on)).toBe("hidden");
  });

  it("gives the first reason that holds: no project, then the monitor off, then the CLI mode off", () => {
    expect(sendAvailability(bug({ project: null }), { isBugMonitorOn: false, isCliLaunchOn: false })).toBe("noProject");
    expect(sendAvailability(bug(), { isBugMonitorOn: false, isCliLaunchOn: false })).toBe("monitorOff");
    expect(sendAvailability(bug(), { isBugMonitorOn: true, isCliLaunchOn: false })).toBe("cliOff");
  });
});

describe("statusLabel and statusColor", () => {
  it("names each status in French, each in its own colour", () => {
    expect(["open", "launched", "fixed", "dismissed"].map((s) => statusLabel(s as Bug["status"]))).toEqual(["ouvert", "lancé", "corrigé", "écarté"]);
    expect(new Set(["open", "launched", "fixed", "dismissed"].map((s) => statusColor(s as Bug["status"]))).size).toBe(4);
  });
});

describe("sendErrorText", () => {
  it("words a refusal by its code, and any other failure with its message", () => {
    expect(sendErrorText("cli_launch_off")).toBe("« Lancer les sessions en CLI » est désactivé dans les Réglages");
    expect(sendErrorText("bug_not_open")).toBe("Ce bug n’est plus ouvert");
    expect(sendErrorText("disk full")).toBe("Envoi impossible : disk full");
    expect(sendErrorText("")).toBe("Envoi impossible : erreur inconnue");
  });
});
