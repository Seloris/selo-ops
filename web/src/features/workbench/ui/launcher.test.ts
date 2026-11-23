import { describe, expect, it } from "vitest";
import { freePresetOf, researchPresetOf, ticketChoiceOf, ticketOfText } from "./launcher.ts";

describe("the entry's ticket choice (workbench FR-36)", () => {
  it("reads « Auto » the first time, then the choice kept, « Auto » for anything else", () => {
    expect(ticketChoiceOf(undefined)).toBe("auto");
    expect(ticketChoiceOf("bug")).toBe("bug");
    expect(ticketChoiceOf("idea")).toBe("idea");
    expect(ticketChoiceOf("manual")).toBe("auto");
    expect(ticketChoiceOf(42)).toBe("auto");
  });
});

describe("a ticket from the text, type chosen by hand (workbench FR-37)", () => {
  it("takes the first line as the title and the whole text in the type's first field", () => {
    expect(ticketOfText("  Export du journal\nune section par version  ", "dev")).toEqual({ title: "Export du journal", fields: { description: "Export du journal\nune section par version" } });
    expect(ticketOfText("Regrouper\nles sessions", "idea")).toEqual({ title: "Regrouper", fields: { text: "Regrouper\nles sessions" } });
    expect(ticketOfText("Toast double\nquand on merge", "bug")).toEqual({ title: "Toast double", fields: { observed: "Toast double\nquand on merge" } });
  });

  it("leaves the fiche empty when the text is its one line", () => {
    expect(ticketOfText(" Filtre par modèle ", "dev")).toEqual({ title: "Filtre par modèle", fields: {} });
  });

  it("cuts a title beyond 200 characters, the whole text kept in the fiche", () => {
    const long = "a".repeat(250);
    const { title, fields } = ticketOfText(long, "dev");
    expect(title).toHaveLength(200);
    expect(title.endsWith("…")).toBe(true);
    expect(fields).toEqual({ description: long });
  });
});

describe("the sessions of the entry (workbench FR-37, FR-38)", () => {
  it("opens the window on the researcher, the text as its question", () => {
    expect(researchPresetOf("Pourquoi ?")).toEqual({ agent: "researcher", request: "Pourquoi ?" });
  });

  it("opens « Session libre… » on the text, empty without one", () => {
    expect(freePresetOf("Trier")).toEqual({ request: "Trier" });
    expect(freePresetOf("")).toEqual({});
  });
});
