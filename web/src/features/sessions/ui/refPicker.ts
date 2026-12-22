import { foldText } from "../../../shared/lib/foldText.ts";
import type { Ticket } from "../../workbench/ui/board.ts";
import { isLaunch, isOpen, type Session } from "../data/sessionView.ts";

// sessions-live FR-251, FR-252: what « @ » and « # » list in « Répondre », and what is typed finds in it. Pure: no React.

// The open sessions but this one, its project's first, the last active first.
export const pickableSessions = (sessions: readonly Session[], self: Pick<Session, "id" | "projectId">): Session[] =>
  sessions
    .filter((s) => isOpen(s) && !isLaunch(s) && s.id !== self.id)
    .sort((a, b) => Number(b.projectId === self.projectId) - Number(a.projectId === self.projectId) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

// The tickets not archived, those merged last, the highest number first.
export const pickableTickets = (tickets: readonly Ticket[]): Ticket[] =>
  tickets.filter((ticket) => ticket.status !== "archived").sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || b.id - a.id);

const wordsOf = (query: string) => foldText(query).split(/\s+/).filter((word) => word !== "");

// Whether every word of the query is in one of the texts.
const holdsWords = (query: string, ...texts: string[]) => {
  const folded = foldText(texts.join("\n"));
  return wordsOf(query).every((word) => folded.includes(word));
};

export const matchingSessions = (sessions: readonly Session[], query: string, projectName: (id: string) => string): Session[] =>
  sessions.filter((s) => holdsWords(query, s.title, projectName(s.projectId), s.branch ?? ""));

export const matchingTickets = (tickets: readonly Ticket[], query: string): Ticket[] => tickets.filter((ticket) => String(ticket.id).startsWith(query.trim()) || holdsWords(query, ticket.title));

// A title cut around what the query found in it.
export function markedParts(text: string, query: string): { text: string; isMarked: boolean }[] {
  const chars = [...text];
  const marked = chars.map(() => false);
  // The folded text, and the character each of its units comes from.
  let folded = "";
  const charAt: number[] = [];
  chars.forEach((char, i) => {
    const unit = foldText(char);
    folded += unit;
    for (let k = 0; k < unit.length; k += 1) charAt.push(i);
  });
  for (const word of wordsOf(query)) {
    for (let at = folded.indexOf(word); at !== -1; at = folded.indexOf(word, at + word.length)) {
      for (const i of charAt.slice(at, at + word.length)) marked[i] = true;
    }
  }
  const parts: { text: string; isMarked: boolean }[] = [];
  chars.forEach((char, i) => {
    const last = parts[parts.length - 1];
    const isMarked = marked[i] === true;
    if (last?.isMarked === isMarked) last.text += char;
    else parts.push({ text: char, isMarked });
  });
  return parts;
}
