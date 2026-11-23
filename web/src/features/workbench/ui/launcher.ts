import type { NewSessionForm } from "../../sessions/ui/newSession.ts";
import { FIELDS_OF, TICKET_TYPES, type TicketFields, type TicketType } from "./board.ts";
import { TITLE_MAX } from "./todoView.ts";

// `workbench` FR-24, FR-36 to FR-41: the Dashboard Projet's « Nouveau ticket » entry. Pure: no React.

// FR-36: « Auto » or a type chosen by hand, the choice made last kept in this browser, « Auto » the first time.
export type TicketChoice = "auto" | TicketType;
export const TICKET_CHOICE_KEY = "selo-ops/workbench/entry-ticket";
export const ticketChoiceOf = (stored: unknown): TicketChoice => TICKET_TYPES.find((type) => type === stored) ?? "auto";

// FR-37: a type chosen by hand creates at once: the first line as the title (cut to 200 characters), the whole text
// in the type's first field when it says more than that line.
export function ticketOfText(text: string, type: TicketType): { title: string; fields: TicketFields } {
  const trimmed = text.trim();
  const line = (trimmed.split(/\r?\n/)[0] ?? "").trim();
  const title = line.length <= TITLE_MAX ? line : `${line.slice(0, TITLE_MAX - 1).trimEnd()}…`;
  const first = type === "bug" ? "observed" : FIELDS_OF[type][0];
  return { title, fields: trimmed === title || first === undefined ? {} : { [first]: trimmed } };
}

// FR-38, `sessions-live` FR-135: « Demander… » opens the window on « Recherche », the text as its question.
export const researchPresetOf = (text: string): Partial<NewSessionForm> => ({ agent: "researcher", request: text });

// FR-37: « Session libre… » opens the window on the project, the text as its request.
export const freePresetOf = (text: string): Partial<NewSessionForm> => (text === "" ? {} : { request: text });
