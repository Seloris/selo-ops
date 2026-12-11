import { useOutletContext } from "react-router";
import type { Favourite, Filing, Life, LifeArea, LifeProject, LifeTodo } from "../ui/lifeView.ts";

// What LifeOS' layout gives each of its pages: the data, the windows it holds, the quick writes.
export interface LifePage {
  life: Life;
  now: number;
  openTodo(todo: LifeTodo | null, defaults?: { filing: Filing; dueDate: string | null }): void;
  openNote(filing: Filing): void;
  openArea(area: LifeArea | null): void;
  openProject(project: LifeProject | null, areaId?: number): void;
  // A favourite given: its window edits it (`life` FR-05).
  openFavourite(filing: Filing, favourite?: Favourite): void;
  addTodo(title: string, filing: Filing, dueDate: string | null): void;
  isAdding: boolean;
  check(todo: LifeTodo, isDone: boolean): void;
  // A check on its way: the boxes wait, so that a double click never skips two occurrences.
  isChecking: boolean;
  removeFavourite(favourite: Favourite): void;
  // A short message at the bottom of the screen (« To-do introuvable », a failed write).
  say(text: string, tone?: "done" | "danger"): void;
}

export const useLifePage = () => useOutletContext<LifePage>();
