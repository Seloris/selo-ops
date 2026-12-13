import { describe, expect, it } from "vitest";
import { INTAKE_JSON_SCHEMA, intakePromptOf, parseSuggestion } from "../../src/features/tickets/tickets.intake.js";

// `ticket` BR-03: Auto's suggestion, read from the run's structured output.

describe("parseSuggestion", () => {
  it("reads a suggestion, its title on one line, what it leaves out absent", () => {
    expect(parseSuggestion({ type: "bug", reason: " Un écart. ", title: "Compteur\n à 0", fields: { observed: "0" } }, "haiku")).toEqual({ type: "bug", reason: "Un écart.", title: "Compteur à 0", fields: { observed: "0" }, model: "haiku" });
    expect(parseSuggestion({ type: "dev", title: "T" }, "haiku")).toEqual({ type: "dev", reason: "", title: "T", fields: {}, model: "haiku" });
  });

  it.each([
    ["no structured output", undefined],
    ["null", null],
    ["a text, JSON included", '{"type":"dev","title":"T"}'],
    ["an unknown type", { type: "task", title: "T" }],
    ["no title", { type: "dev" }],
    ["a blank title", { type: "dev", title: "  " }],
    ["an empty field", { type: "dev", title: "T", fields: { description: "" } }],
  ])("reads %s as no suggestion", (_, output) => {
    expect(parseSuggestion(output, "haiku")).toBeNull();
  });
});

describe("the intake's question", () => {
  it("asks for the validated shape, with no `$schema` key, which the CLI refuses, only the type and the title required", () => {
    expect(INTAKE_JSON_SCHEMA).not.toHaveProperty("$schema");
    expect(INTAKE_JSON_SCHEMA).toMatchObject({ type: "object", required: ["type", "title"], properties: { type: { enum: ["dev", "idea", "bug"] }, fields: { type: "object" } } });
  });

  it("says in words what the schema cannot: the language, the reason, the title's length and each type's fields", () => {
    const prompt = intakePromptOf("du texte");
    for (const rule of ["its texts in French", "one sentence on why this type", "one line, at most 80 characters", 'fields for "bug"', "Leave out a field the note does not tell"]) expect(prompt).toContain(rule);
    expect(prompt).not.toContain("JSON");
  });
});
