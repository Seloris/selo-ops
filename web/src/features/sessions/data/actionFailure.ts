import { problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";

// A failed action on a session, with the problem's code: the page says why in its own words (a stop refused, Claude
// Code missing or silent), Claude Code's own words as the detail.
export class ActionFailure extends Error {
  readonly code: string | null;

  constructor(code: string | null, message: string) {
    super(message);
    this.code = code;
    this.name = "ActionFailure";
  }
}

export const actionFailureOf = (error: { code?: string }) => new ActionFailure(error.code ?? null, problemMessage(error));

type Problem = components["schemas"]["ProblemDetails"];
export type InstanceProgram = NonNullable<Problem["programs"]>[number];

// sessions-live FR-257: a hand-over's refusal, with the programs « Lancé ailleurs » to confirm, or the one Selo Ops cannot place in the project.
export class InstanceFailure extends ActionFailure {
  readonly programs: InstanceProgram[] | null;
  readonly held: Problem["held"] | null;

  constructor(problem: Partial<Problem>) {
    super(problem.code ?? null, problemMessage(problem));
    this.programs = problem.programs ?? null;
    this.held = problem.held ?? null;
  }
}
