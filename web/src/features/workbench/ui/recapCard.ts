import type { components } from "../../../api/schema.d.ts";
import type { PrFile } from "./prFiles.ts";
import type { LandingEntry } from "./workbenchView.ts";

type Session = components["schemas"]["SessionRow"];
type ChangelogLink = components["schemas"]["ChangelogLink"];

// `project` BR-11: what opens the work's PR detail: its landing entry while open, its commit once landed.
export type PrTarget = { entry: string } | { sha: string };

export interface RecapFacts {
  changelog: readonly string[];
  recap: string | null;
  // The PR detail's files; null when git no longer has them, undefined while not read.
  files: readonly PrFile[] | null | undefined;
  pr: PrTarget | null;
  devId: string | null;
  landingId: string | null;
}

export interface RecapCard {
  changelog: string[];
  recap: string | null;
  counts: { files: number; added: number; removed: number } | null;
  pr: PrTarget | null;
  devId: string | null;
  landingId: string | null;
}

// `project` BR-11: the card's pieces, each left out when not known, the link to where the card sits (the PR detail, or a
// session's detail) left out; no card when nothing is left. A binary file counts, its lines unknown.
export function recapCardOf(f: RecapFacts, here: "pr" | { sessionId: string }): RecapCard | null {
  const self = here === "pr" ? null : here.sessionId;
  const card: RecapCard = {
    changelog: f.changelog.filter((e) => e.trim() !== ""),
    recap: f.recap?.trim() ? f.recap : null,
    counts: f.files ? { files: f.files.length, added: sum(f.files, "added"), removed: sum(f.files, "removed") } : null,
    pr: here === "pr" ? null : f.pr,
    devId: f.devId === self ? null : f.devId,
    landingId: f.landingId === self ? null : f.landingId,
  };
  const isEmpty = card.changelog.length === 0 && card.recap === null && card.counts === null && card.pr === null && card.devId === null && card.landingId === null;
  return isEmpty ? null : card;
}

const sum = (files: readonly PrFile[], key: "added" | "removed") => files.reduce((n, f) => n + (f[key] ?? 0), 0);

// A work and the session that developed it, null when not known.
export type Work = { kind: "open"; entry: LandingEntry; devId: string | null } | { kind: "landed"; sha: string; entries: string[]; devId: string | null };

const isSameWork = (a: Work, b: Work | null) => (a.kind === "open" ? b?.kind === "open" && b.entry.worktree === a.entry.worktree : b?.kind === "landed" && b.sha === a.sha);

// `project` BR-11: a work's card facts: its developer's recap only while the work is that developer's newest (`newest`,
// `sessions-live` FR-116), the export keeping one recap per session; its landing session the one given, else the developer's.
export function factsOfWork(
  work: Work,
  newest: Work | null,
  developer: Pick<Session, "recap" | "landedBy"> | undefined,
  files: RecapFacts["files"],
  landingId: string | null = null,
): RecapFacts {
  return {
    changelog: work.kind === "open" ? (work.entry.changelog === null ? [] : [work.entry.changelog]) : work.entries,
    recap: isSameWork(work, newest) ? (developer?.recap ?? null) : null,
    files,
    pr: work.kind === "open" ? { entry: work.entry.worktree } : { sha: work.sha },
    devId: work.devId,
    landingId: landingId ?? developer?.landedBy ?? null,
  };
}

// `sessions-live` FR-116: the work a session developed (a landing session: the one of the session it lands): its open landing
// entry, else its newest landed PR, the first of its changelog links, with every entry that commit added; null for a session
// tied to no work.
// shortcut: the links come in the changelog's file order, newest first as selo writes it; a changelog kept oldest first
// would give the oldest work, upgrade if the links ever carry their commit's date.
export function workOfSession(s: Pick<Session, "id" | "isLanding" | "landingOf">, entries: readonly LandingEntry[], links: readonly ChangelogLink[]): Work | null {
  const devId = s.isLanding ? s.landingOf : s.id;
  if (devId === null) return null;
  const entry = entries.find((e) => e.sessionId === devId);
  if (entry !== undefined) return { kind: "open", entry, devId };
  const sha = links.find((l) => l.sessionId === devId && l.sha !== null)?.sha ?? null;
  return sha === null ? null : { kind: "landed", sha, entries: links.filter((l) => l.sha === sha).map((l) => l.entry), devId };
}
