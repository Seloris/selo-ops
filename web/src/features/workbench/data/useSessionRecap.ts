import type { components } from "../../../api/schema.d.ts";
import { useChangelogLinksQuery } from "../../projects/data/useChangelogLinksQuery.ts";
import { useProjectChangelogQuery } from "../../projects/data/useProjectChangelogQuery.ts";
import { factsOfWork, recapCardOf, workOfSession, type RecapCard } from "../ui/recapCard.ts";
import { useEntryFilesQuery, useLandedPrQuery, useLandingsQuery } from "./useWorkbench.ts";

type Session = components["schemas"]["SessionRow"];

// `sessions-live` FR-116: the « Récap » card of the work a session developed or lands, from the queries the Dashboard
// Projet and the Journal already read (the same caches): its project's landing entries and changelog links, then its PR's
// files, read once per commit; null for a session tied to no work, or while its project is not known.
export function useSessionRecap(session: Session | null, sessions: readonly Session[], projectId: string | null): RecapCard | null {
  const id = session === null ? null : projectId;
  const landings = useLandingsQuery(id);
  const changelog = useProjectChangelogQuery(id);
  const links = useChangelogLinksQuery(id, changelog.data);
  const work = session === null ? null : workOfSession(session, landings.data?.entries ?? [], links.data ?? []);
  const entryFiles = useEntryFilesQuery(id ?? "", work?.kind === "open" ? work.entry : null);
  const landed = useLandedPrQuery(id ?? "", work?.kind === "landed" ? work.sha : null);
  if (session === null || work === null) return null;
  const developer = sessions.find((s) => s.id === work.devId);
  return recapCardOf(factsOfWork(work, work, developer, work.kind === "open" ? entryFiles.data : landed.data?.files, session.isLanding ? session.id : null), { sessionId: session.id });
}
