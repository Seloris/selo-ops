import type { components } from "../../../api/schema.d.ts";
import { t, tn, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import type { DotTone } from "../../../shared/ui/StatusDot.tsx";
import { errorText, isRetained, statusColor, statusLabel, statusOf, type LandingEntry } from "./workbenchView.ts";

// `workbench` FR-77 to FR-83, `project` BR-56 to BR-63: « File de test », from what the api says of the branch taken and of
// the finished ones. Pure: no React.

export type Queue = NonNullable<components["schemas"]["LandingsResponse"]["testQueue"]>;
export type UnderTest = NonNullable<components["schemas"]["BranchUnderTest"]>;
export type LandingTest = NonNullable<components["schemas"]["LandingTest"]>;
type FreeBlock = NonNullable<components["schemas"]["FreeBlock"]>;
type Tested = Pick<LandingEntry, "test">;

// FR-79: the branches waiting, the oldest first.
export const testWaitingOf = <E extends Tested>(entries: readonly E[]): E[] => entries.filter((e) => e.test?.rank != null).sort((a, b) => (a.test?.rank ?? 0) - (b.test?.rank ?? 0));
export const testCount = (queue: Queue, entries: readonly Tested[]): number => (queue.underTest === null ? 0 : 1) + testWaitingOf(entries).length;

export const freeBlockText = ({ code, files }: FreeBlock): string =>
  code === "uncommitted" && files.length > 0 ? t("workbench.testQueue.free.uncommittedFiles", { files: files.map((f) => f.file).join(", ") }) : t(`workbench.testQueue.free.${code}`);

// FR-78: its session at work or waiting on the person; one just launched is not in the export yet.
const LAUNCHED_MS = 60_000;
export function agentAtWork({ agent, sessionId, since }: UnderTest, now: number): "working" | "waiting" | null {
  if (agent === "stopped") return null;
  if (agent !== null) return agent;
  return sessionId !== null && now - Date.parse(since) < LAUNCHED_MS ? "working" : null;
}

// FR-78, `project` BR-78: the branch waits for the app's one instance, or lent it to a session's browser test.
export function instanceStateText({ instance, state }: UnderTest): string | null {
  if (instance === null || state === "merging" || state === "merge-failed") return null;
  if (instance.state === "waiting") return t("sessions.instance.state");
  return t("workbench.testQueue.instance.lent", { session: instance.sessionTitle ?? t("workbench.error.aSession") });
}
// FR-85: a waiting session's title without the « #{n} » its number shows.
export const waitingTitle = ({ title, ticketId }: Pick<Queue["waiting"][number], "title" | "ticketId">): string =>
  ticketId !== null && title.startsWith(`#${String(ticketId)} `) ? title.slice(String(ticketId).length + 2) : title;

// « Relancer le merge » is « Validé » again, « Remettre en test » and « Relancer la mise à jour » are « Tester » again.
export type TestAction = "validate" | "problem" | "abandon" | "relaunch" | "retest" | "resume";
export type TestBlock = "held" | "updating" | "correcting" | "waiting" | "instance" | "lent";
const isUpdateStopped = (u: UnderTest) => u.failure !== null || u.agent === "stopped";
// FR-78: the actions of the branch taken, in order, each with why it waits.
export function actionsOfTest(u: UnderTest, { isHeld, now }: { isHeld: boolean; now: number }): { action: TestAction; blocked: TestBlock | null }[] {
  if (u.state === "merging") return [];
  const agent = agentAtWork(u, now);
  // `project` BR-78: no validation while the instance is waited for or lent; the other actions stay.
  const held = u.instance !== null ? (u.instance.state === "lent" ? "lent" : "instance") : isHeld ? "held" : null;
  if (u.state === "merge-failed") return [{ action: "relaunch", blocked: held }, { action: "retest", blocked: null }, { action: "abandon", blocked: null }];
  if (u.state === "updating") {
    const isStopped = agent === null && isUpdateStopped(u);
    return [{ action: "validate", blocked: "updating" }, { action: "problem", blocked: "updating" }, ...(isStopped ? [{ action: "resume" as const, blocked: null }] : []), { action: "abandon", blocked: isStopped ? null : agent === "waiting" ? "waiting" : "updating" }];
  }
  const busy = agent === "working" ? "correcting" : agent;
  return [{ action: "validate", blocked: busy ?? held }, { action: "problem", blocked: busy }, { action: "abandon", blocked: busy }];
}

export type BlockTone = "warn" | "working" | "landing" | "failed" | "idle";
export function blockToneOf(u: UnderTest, now: number): BlockTone {
  if (u.state === "merging") return "landing";
  if (u.state === "merge-failed") return "failed";
  const agent = agentAtWork(u, now);
  if (agent === "working" || (u.state === "updating" && agent === null && !isUpdateStopped(u))) return "working";
  // Waiting for the instance, or lent, it asks nothing of the person.
  return u.instance !== null && agent === null && (u.state === "testing" || u.state === "retest") ? "idle" : "warn";
}
export const TONE_COLOR: Record<BlockTone, string> = { warn: "var(--warn)", working: "var(--working)", landing: "var(--land-landing)", failed: "var(--land-failed)", idle: "var(--text-muted)" };
// FR-77: the queue's dot: blue while something works, amber while the person's word is awaited.
export function dotOf(u: UnderTest | null, now: number): DotTone | null {
  if (u === null) return null;
  const tone = blockToneOf(u, now);
  if (tone === "idle") return "idle";
  return tone === "working" || tone === "landing" ? "pulse" : "warn";
}

export const updateText = ({ conflicts }: UnderTest, base: string): string =>
  conflicts.length === 0 ? t("workbench.testQueue.update", { base }) : tn("workbench.testQueue.conflicts", conflicts.length);
// FR-10: worded by its code; a failed landing's reason is the entry's own, as on an « Échec » one.
export function failureText({ code, message }: NonNullable<UnderTest["failure"]>): string {
  if (code === "landing_failed") return message ?? t("workbench.error.landingFailed");
  return errorText(code, message ?? "");
}

// FR-83: what the checkout is held by: the branch under test, or its merge, during which it is back on the base branch.
export function checkoutHoldOf(queue: Queue | null): { testedBranch: string | null; isMerging: boolean } {
  const u = queue?.underTest ?? null;
  if (u === null || u.state === "merge-failed") return { testedBranch: null, isMerging: false };
  return u.state === "merging" ? { testedBranch: null, isMerging: true } : { testedBranch: u.branch, isMerging: false };
}

// FR-83, `settings` BR-35: it will go to the merge with no other click, never a « Échec » one.
export const goesAlone = (e: Pick<LandingEntry, "status" | "test" | "isHeld" | "isInGuidedReview" | "migrations">, isMergeAuto: boolean): boolean =>
  e.status !== "failed" && e.test !== null && !e.test.isTested && !isRetained(e) && (e.test.isMergeAsked || (isMergeAuto && e.migrations.length === 0));

export const nthText = (n: number): string => (n === 1 ? t("workbench.testQueue.first") : t("workbench.testQueue.nth", { n }));
// FR-42: a finished branch's place in the queues, null where its landing status says it.
export function testTagOf(e: Pick<LandingEntry, "test" | "status" | "isOrphan" | "stall" | "isLaunched">): { label: string; color: string } | null {
  if (e.test === null) return null;
  const { underTest, rank, isTested } = e.test;
  if (underTest !== null) {
    // The checkout goes back to the base branch first: its entry reads « Prêt » until the landing takes it.
    if (underTest.state === "merging") return { label: statusLabel("landing"), color: statusColor("landing") };
    return underTest.state === "merge-failed" ? { label: t("workbench.testQueue.state.merge-failed"), color: TONE_COLOR.failed } : { label: t("workbench.testQueue.state.testing"), color: TONE_COLOR.warn };
  }
  if (rank !== null) return { label: t("workbench.testQueue.toTest", { nth: nthText(rank) }), color: "var(--text-muted)" };
  return !isTested && !e.isLaunched && statusOf(e) === "ready" ? { label: t("workbench.testQueue.untested"), color: "var(--text-muted)" } : null;
}

// The branch last seen merging: merged once it left the queue with its entry.
export function landedTestOf(merging: { worktree: string; branch: string }, queue: Queue | null, entries: readonly Pick<LandingEntry, "worktree">[]): "running" | "landed" | "over" {
  const u = queue?.underTest ?? null;
  if (u?.branch === merging.branch) return u.state === "merging" ? "running" : "over";
  return queue !== null && !entries.some((e) => e.worktree === merging.worktree) ? "landed" : "over";
}

export const stateText = (state: UnderTest["state"], base: string): string => t(`workbench.testQueue.state.${state}` as MessageKey, { base });
