import { t } from "../../../shared/lib/i18n/index.ts";
import { isOpen, isTodo, stateOf, type Agent, type AgentKind, type Nested, type Session } from "../data/sessionView.ts";

// sessions-live FR-137 to FR-139: a project's research and recette sessions, each kind on its own folding line under
// « Agents ». Pure: no React.

export type Category = "research" | "recette";
export const CATEGORIES: readonly Category[] = ["research", "recette"];

// The launcher's destination (`researcher` BR-06, `qa` BR-01) holding a category's model, proposals and last recette.
export const CATEGORY_AGENT: Record<Category, AgentKind> = { research: "researcher", recette: "qaTester" };

export const categoryOf = (s: Pick<Session, "isResearch" | "isRecette">): Category | null => (s.isResearch ? "research" : s.isRecette ? "recette" : null);

export interface CategoryGroup {
  category: Category;
  // Its trees, with the block's depths.
  nested: Nested;
  // Its pinned trees, still shown while the line is folded (FR-139).
  pinned: Nested;
}

// FR-137: a block's trees whose root is a research or a recette, by category, the rest kept in order; a pinned root stays
// in its category, first as the block sorts it (FR-09); an empty category is left out.
export function splitCategories(nested: Nested, pinnedIds: ReadonlySet<string>): { rest: Nested; groups: CategoryGroup[] } {
  const trees: Session[][] = [];
  for (const s of nested.sessions) {
    if ((nested.nodes.get(s.id)?.depth ?? 0) === 0 || trees.length === 0) trees.push([]);
    trees[trees.length - 1]!.push(s);
  }
  const rows = new Map<Category | null, Session[]>();
  const pinned = new Map<Category, Session[]>();
  for (const tree of trees) {
    const category = categoryOf(tree[0]!);
    rows.set(category, [...(rows.get(category) ?? []), ...tree]);
    // A tree counts as pinned when one of its rows not archived is (FR-09).
    if (category !== null && tree.some((s) => !s.isArchived && pinnedIds.has(s.id))) pinned.set(category, [...(pinned.get(category) ?? []), ...tree]);
  }
  const groups = CATEGORIES.filter((c) => rows.has(c)).map((category) => ({
    category,
    nested: { sessions: rows.get(category)!, nodes: nested.nodes },
    pinned: { sessions: pinned.get(category) ?? [], nodes: nested.nodes },
  }));
  return { rest: { sessions: rows.get(null) ?? [], nodes: nested.nodes }, groups };
}

// FR-137: a category's trees as the children of its line, one level deeper; the look alone, no parent is recorded.
export const underLine = ({ sessions, nodes }: Nested): Nested => ({ sessions, nodes: new Map([...nodes].map(([id, n]) => [id, { ...n, depth: n.depth + 1 }])) });

// FR-138: the badges a category's line rolls up from its sessions not archived.
export interface CategoryBadges {
  toValidate: number;
  working: number;
  stopped: number;
}

export function categoryBadges(sessions: readonly Session[]): CategoryBadges {
  const shown = sessions.filter((s) => !s.isArchived);
  const isWorking = (s: Session) => isOpen(s) && (s.state === "working" || s.state === "starting");
  return {
    toValidate: shown.filter((s) => isTodo(s) && stateOf(s) !== "stopped").length,
    working: shown.filter(isWorking).length,
    stopped: shown.filter((s) => isTodo(s) && stateOf(s) === "stopped").length,
  };
}

export const categoryCount = (sessions: readonly Session[]) => sessions.filter((s) => !s.isArchived).length;

// FR-139: why the line unfolds by itself, a session of its own « à traiter »; null when none is.
export function categoryAutoText(category: Category, sessions: readonly Session[]): string | null {
  const todo = sessions.filter((s) => !s.isArchived && isTodo(s));
  if (todo.length === 0) return null;
  const kind = todo.some((s) => stateOf(s) === "to-validate") ? "toValidate" : todo.some((s) => stateOf(s) === "stopped") ? "stopped" : "waiting";
  return t(`sessions.category.auto.${category}.${kind}`);
}

// FR-138: the line's quiet text: the project's last recette reported, else « au calme » while nothing runs nor waits.
export function categoryCalmText(category: Category, agent: Agent | undefined, badges: CategoryBadges): string | null {
  const last = category === "recette" ? agent?.lastRecette : null;
  if (last && last.state !== "running" && last.counts !== null) return t("sessions.category.lastRecette", last.counts);
  return badges.toValidate + badges.working + badges.stopped === 0 ? t("sessions.agents.calm") : null;
}

// FR-138, `qa` BR-01: two recettes of a project at once; « Lancer une recette » waits for one to end.
export const isRecetteFull = (sessions: readonly Session[]) => sessions.filter((s) => s.isRecette && isOpen(s) && (s.state === "working" || s.state === "starting")).length >= 2;

// FR-139: the categories the person unfolded, as « {project}:{category} », remembered in the browser; folded by default.
export const UNFOLDED_KEY = "selo-ops/categories-unfolded";
export const categoryKey = (projectKey: string, category: Category) => `${projectKey}:${category}`;
