import type { components } from "../../../api/schema.d.ts";
import { localDay, parseEntry, type ChangeKind } from "../../projects/ui/changelog.ts";
import { orderedBy } from "../../sessions/ui/projectOrder.ts";

// deliveries FR-01 to FR-04: the projects' landed entries, by local day of their landing commit, newest first.

type ProjectDeliveries = components["schemas"]["ProjectDeliveries"];
export type Delivery = components["schemas"]["Delivery"];

// FR-02: the days shown at first, and added by each « Voir plus ».
export const DAYS_STEP = 30;

export interface DeliveryProject {
  id: string;
  name: string;
  // The versions its entries of the day landed in, newest first, each once.
  versions: string[];
  // Newest first.
  entries: Delivery[];
}

export interface DeliveryDay {
  // `YYYY-MM-DD`, local.
  date: string;
  projects: DeliveryProject[];
}

// The first local day of a window of `days` days ending today (today and the `days` − 1 before).
export function firstDay(today: string, days: number): string {
  const [y, m, d] = today.split("-").map(Number);
  return new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, (d ?? 1) - (days - 1))).toISOString().slice(0, 10);
}

const dayOf = (e: Delivery) => localDay(Date.parse(e.at));

// FR-01, FR-03: the days from `from` on that hold an entry, each with its projects in the person's order of Sessions live
// (`sessions-live` FR-05), the ones not placed after in the incoming order.
export function deliveryDays(projects: readonly ProjectDeliveries[], order: readonly string[], from: string): DeliveryDay[] {
  const byDay = new Map<string, Map<string, DeliveryProject>>();
  for (const p of orderedBy(projects, (q) => q.sessionsProjectId, order)) {
    for (const e of [...p.entries].sort((a, b) => b.at.localeCompare(a.at))) {
      const date = dayOf(e);
      if (date < from) continue;
      const day = byDay.get(date) ?? new Map<string, DeliveryProject>();
      byDay.set(date, day);
      const shown = day.get(p.id) ?? { id: p.id, name: p.name, versions: [], entries: [] };
      day.set(p.id, shown);
      shown.entries.push(e);
      if (e.version !== null && !shown.versions.includes(e.version)) shown.versions.push(e.version);
    }
  }
  return [...byDay].sort(([a], [b]) => b.localeCompare(a)).map(([date, day]) => ({ date, projects: [...day.values()] }));
}

// FR-02: « Voir plus » shows while an entry landed before the window.
export const hasOlder = (projects: readonly ProjectDeliveries[], from: string) => projects.some((p) => p.entries.some((e) => dayOf(e) < from));

// FR-04: an entry's kind as the changelog writes it (« Ajouté », `Fixed`), its colour's kind, and its text; no word for
// an entry with none.
export function entryParts(entry: string): { kind: ChangeKind; word: string | null; text: string } {
  const parsed = parseEntry(entry);
  const at = entry.indexOf(parsed.text);
  const word = at <= 0 ? null : entry.slice(0, at).replace(/[\s—–:-]+$/, "").trim() || null;
  return { kind: parsed.kind, word, text: parsed.text };
}
