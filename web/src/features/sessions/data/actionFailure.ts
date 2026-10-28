import { problemMessage } from "../../../api/client.ts";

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
