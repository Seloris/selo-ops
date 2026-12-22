import { t, tn, type MessageKey } from "../../../shared/lib/i18n/index.ts";

// sessions-live FR-185: Claude Code's name of a Selo Ops tool (`session` BR-76, BR-81, `ticket` BR-22, `dev-agent` BR-17).
const PREFIX = "mcp__plugin_selo-flow_selo-ops__";

const LABELS: Record<string, MessageKey> = {
  list_children: "sessions.seloOps.list_children",
  list_projects: "sessions.seloOps.list_projects",
  launch_child: "sessions.seloOps.launch_child",
  reply_child: "sessions.seloOps.reply_child",
  answer_wait: "sessions.seloOps.answer_wait",
  chain_after: "sessions.seloOps.chain_after",
  drop_held: "sessions.seloOps.drop_held",
  hand_off: "sessions.seloOps.hand_off",
  ask_research: "sessions.seloOps.ask_research",
  read_conversation: "sessions.seloOps.read_conversation",
  list_tickets: "sessions.seloOps.list_tickets",
  create_ticket: "sessions.seloOps.create_ticket",
  update_ticket: "sessions.seloOps.update_ticket",
  delete_ticket: "sessions.seloOps.delete_ticket",
  research_ticket: "sessions.seloOps.research_ticket",
  launch_ticket: "sessions.seloOps.launch_ticket",
  list_landings: "sessions.seloOps.list_landings",
  land: "sessions.seloOps.land",
  remove_landing: "sessions.seloOps.remove_landing",
  archive_merged_sessions: "sessions.seloOps.archive_merged_sessions",
  clean_worktrees: "sessions.seloOps.clean_worktrees",
  list_sessions: "sessions.seloOps.list_sessions",
};

const bareOf = (name: string): string | null => (name.startsWith(PREFIX) ? name.slice(PREFIX.length) : null);

// A Selo Ops tool's « {libellé} », its bare name when unknown; null for any other tool.
export function seloOpsLabel(name: string): string | null {
  const bare = bareOf(name);
  if (bare === null) return null;
  const key = LABELS[bare];
  return key === undefined ? bare : t(key);
}

// « Selo Ops · {libellé} » for a Selo Ops tool; any other tool's name as it is.
export function toolLabel(name: string): string {
  const label = seloOpsLabel(name);
  return label === null ? name : t("sessions.seloOps.label", { label });
}

// The API's raw target worded: a cleanup's count of worktrees, its preview (no target) « aperçu »; a hand-off's or a
// research's project id, its first word, as the project's name when known; the rest as it is.
export function toolTarget(name: string, target: string | null, projectName: (id: string) => string | null = () => null): string | null {
  const bare = bareOf(name);
  if (bare === "clean_worktrees") return target === null ? t("sessions.seloOps.preview") : tn("sessions.seloOps.worktrees", Number(target));
  if ((bare === "hand_off" || bare === "ask_research") && target !== null) {
    const [id = "", ...text] = target.split(" ");
    return [projectName(id) ?? id, ...text].join(" ");
  }
  return target;
}
