import type { components } from "../../../api/schema.d.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import type { ConversationMessage } from "../../sessions/data/conversation.ts";

export type Bug = components["schemas"]["BugEntry"];
type BugsResponse = components["schemas"]["BugsResponse"];

export const openCount = (bugs: Bug[]) => bugs.filter((b) => b.status === "open").length;

// sessions-live FR-100: the counts the monitor's session shows, null at 0 open bugs.
export interface MonitorBugs {
  open: number;
  total: number;
}

export function monitorCount(data: Pick<BugsResponse, "bugs"> | undefined): MonitorBugs | null {
  const open = data ? openCount(data.bugs) : 0;
  return data && open > 0 ? { open, total: data.bugs.length } : null;
}

// `bug-monitor` BR-17, sessions-live FR-107: why no fix can be handed now, sessions-live FR-60's reason first, then the
// export holding no project for Selo Ops' checkout, then that project having no dev agent, for a bug of Selo Ops' own only:
// another project's dev agent is started by the hand-off (`dev-agent` BR-14); null when one can.
export type FixBlock = "cliOff" | "apiDown" | "noProject" | "noDevAgent";

export function fixBlockOf(seloOpsProject: BugsResponse["seloOpsProject"], newSessionBlock: "cliOff" | "apiDown" | null, bug: Pick<Bug, "fixProjectId">): FixBlock | null {
  if (newSessionBlock !== null) return newSessionBlock;
  if (seloOpsProject === null) return "noProject";
  return seloOpsProject.devAgentId === null && fixProjectOf(bug, seloOpsProject.id) === seloOpsProject.id ? "noDevAgent" : null;
}

// `bug-monitor` BR-06, BR-17: the project whose dev agent gets a bug's fix, the one holding its defect, Selo Ops' unless named.
export const fixProjectOf = (bug: Pick<Bug, "fixProjectId">, seloOpsProjectId: string) => bug.fixProjectId ?? seloOpsProjectId;

export const fixBlockText = (block: FixBlock) =>
  block === "noProject" ? t("bugs.fix.noProject") : block === "noDevAgent" ? t("bugs.fix.noDevAgent") : t(`sessions.new.${block}`);

// `bug-monitor` BR-17: the fix prompt without its leading `/selo-flow:pilot`, which the dev agent adds with its own options.
export const fixRequestOf = (fixPrompt: string) => fixPrompt.trim().replace(/^\/selo-flow:pilot\s+/, "");

// `bug-monitor` BR-17, sessions-live FR-107: what the fix is asked, the session it was found in to read first.
export const fixTextOf = (bug: Bug) =>
  `${fixRequestOf(bug.fixPrompt)} Read the session ${bug.sessionId} it was found in through Selo Ops (its entry and its conversation), reproduce the bug first, then fix it.`;

const BUG_ID = /\b\d{8}-\d{6}-\d+\b/g;

// sessions-live FR-107: each « ouvert » or « lancé » bug of the list under the first reply of Claude whose text names its
// id, the message that noted it; keyed by the message's offset.
export function bugsNotedIn(messages: readonly ConversationMessage[], bugs: readonly Bug[]): Map<number, Bug[]> {
  const left = new Map(bugs.filter((b) => b.status === "open" || b.status === "launched").map((b) => [b.id, b]));
  const noted = new Map<number, Bug[]>();
  for (const message of messages) {
    if (message.role !== "claude") continue;
    for (const part of message.parts) {
      if (part.kind !== "text") continue;
      for (const [id] of part.text.matchAll(BUG_ID)) {
        const bug = left.get(id);
        if (bug === undefined) continue;
        left.delete(id);
        noted.set(message.offset, [...(noted.get(message.offset) ?? []), bug]);
      }
    }
  }
  return noted;
}
