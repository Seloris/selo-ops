import { useId, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router";
import type { components } from "../../../api/schema.d.ts";
import { diffRows } from "../../../shared/lib/diffRows.ts";
import { formatAge } from "../../../shared/lib/formatAge.ts";
import { t, tn, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Checkbox } from "../../../shared/ui/Checkbox.tsx";
import { DiffTable } from "../../../shared/ui/DiffTable.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { ChevronDownIcon, ChevronRightIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { MessageMarkdown } from "../../sessions/ui/MessageMarkdown.tsx";
import { startsFolded, type PrFile } from "./prFiles.ts";
import { ideaKey, ideaTitle, isAsked, statusColor, statusLabel, statusOf, trainOf, type Idea, type LandAvailability, type LandingEntry, type LaunchAvailability, type RelaunchAvailability, type RunningLanding } from "./workbenchView.ts";
import styles from "./WorkbenchParts.module.css";

const ageOf = (iso: string, now: number) => formatAge(now - Date.parse(iso), { s: t("app.age.s"), min: t("app.age.min"), h: t("app.age.h"), d: t("app.age.d") });
export const sessionLink = (sessionId: string) => `/?session=${encodeURIComponent(sessionId)}`;
const colorOf = (e: LandingEntry) => ({ "--entry-color": statusColor(statusOf(e)) }) as CSSProperties;

// `workbench` FR-02: the entries newest first, each with its status, subject, worktree and age.
export function EntryList({ entries, selected, now, onSelect }: { entries: LandingEntry[]; selected: string | null; now: number; onSelect(worktree: string): void }) {
  return (
    <ul className={styles.list} aria-label={t("workbench.landings.label")}>
      {entries.map((e) => (
        <li key={e.worktree}>
          <button
            type="button"
            className={e.worktree === selected ? `${styles.row} ${styles.selected}` : styles.row}
            aria-current={e.worktree === selected ? "true" : undefined}
            style={colorOf(e)}
            onClick={() => onSelect(e.worktree)}
          >
            <span className={styles.dot} aria-hidden="true" />
            <span className={styles.title}>{e.subject}</span>
            <span className={styles.meta}>
              <Tag size="sm" color={statusColor(statusOf(e))}>
                {statusLabel(statusOf(e))}
              </Tag>
              {isAsked(e) && <Tag size="sm">{t("workbench.land.requested")}</Tag>}
              <span className={styles.project}>{e.worktree}</span>
              <span className={styles.age}>{t("workbench.age", { age: ageOf(e.readyAt, now) })}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// `workbench` FR-03 to FR-07: one entry's facts, its body as Claude's Markdown, and its actions.
export function EntryDetail({
  entry,
  land,
  isLandPending,
  onLand,
  launch,
  isLaunchPending,
  onLaunch,
  onOpenFolder,
  onRemove,
  onBack,
  onExplore,
  files,
  recap,
}: {
  entry: LandingEntry;
  // `project` BR-11: its « Récap » card, null when none.
  recap: ReactNode;
  // The files its branch changes against its merge base; `data` null when git no longer has the branch.
  files: { data: PrFile[] | null | undefined; isPending: boolean; error: string | null };
  land: LandAvailability;
  isLandPending: boolean;
  onLand(): void;
  launch: LaunchAvailability;
  isLaunchPending: boolean;
  onLaunch(): void;
  onOpenFolder(): void;
  onRemove(): void;
  onBack(): void;
  // FR-33: the diff explorer on the PR's changes, on that file, or on the first one when null.
  onExplore(file: string | null): void;
}) {
  const reasonId = useId();
  const status = statusOf(entry);
  return (
    <article className={styles.detail}>
      <BackButton onBack={onBack} />
      {recap}
      <h2 className={styles.detailTitle}>{entry.subject}</h2>
      <dl className={styles.facts}>
        <dt>{t("workbench.detail.status")}</dt>
        <dd>
          <Tag size="sm" color={statusColor(status)}>
            {statusLabel(status)}
          </Tag>{" "}
          {isAsked(entry) && <Tag size="sm">{t("workbench.land.requested")}</Tag>}
        </dd>
        <dt>{t("workbench.detail.branch")}</dt>
        <dd className={styles.detailMono}>{entry.branch}</dd>
        <dt>{t("workbench.detail.commit")}</dt>
        <dd className={styles.detailMono}>{entry.sha}</dd>
        <dt>{t("workbench.detail.worktree")}</dt>
        <dd className={styles.detailMono}>{entry.path}</dd>
      </dl>
      {entry.body.trim() !== "" && (
        <section className={styles.section}>
          <h3 className={styles.heading}>{t("workbench.detail.body")}</h3>
          <MessageMarkdown text={entry.body} />
        </section>
      )}
      <div className={styles.actions}>
        <LandButtons entry={entry} land={land} isLandPending={isLandPending} onLand={onLand} launch={launch} isLaunchPending={isLaunchPending} onLaunch={onLaunch} reasonId={reasonId} />
        <SessionLink sessionId={entry.sessionId} />
        <Button size="sm" variant="quiet" onClick={onOpenFolder}>
          {t("workbench.detail.openFolder")}
        </Button>
        <Button size="sm" variant="danger" onClick={onRemove}>
          {t("workbench.remove.button")}
        </Button>
      </div>
      {(land === "noAgent" || land === "agentOff") && (
        <p id={reasonId} className={styles.reason}>
          {t(land === "noAgent" ? "workbench.land.noAgent" : "workbench.land.agentOff")}
        </p>
      )}
      {entry.status === "failed" && entry.reason !== null && (
        <p className={styles.launched}>
          <span className={styles.launchedText}>{t("workbench.detail.reason", { reason: entry.reason })}</span>
        </p>
      )}
      {files.isPending ? (
        <LoadingState>{t("workbench.files.loading")}</LoadingState>
      ) : files.error !== null ? (
        <ErrorMessage>{t("workbench.files.error", { message: files.error })}</ErrorMessage>
      ) : (
        <PrFiles files={files.data ?? null} goneText={t("workbench.files.branchGone")} onExplore={onExplore} />
      )}
    </article>
  );
}

export type LandedPr = components["schemas"]["LandedPr"];
export type LandedPrDetail = components["schemas"]["LandedPrDetail"];

const dayOf = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });

// `workbench` FR-26: « Validées », the landed PRs newest first, each with its subject, version, date and short hash; « Voir plus »
// while older ones remain; a history git cannot read said above the rows already read, without hiding the rest of « PR ».
export function LandedList({
  prs,
  selected,
  isPending,
  isFailed,
  hasMore,
  isMorePending,
  onMore,
  onSelect,
}: {
  prs: LandedPr[];
  selected: string | null;
  isPending: boolean;
  isFailed: boolean;
  hasMore: boolean;
  isMorePending: boolean;
  onMore(): void;
  onSelect(sha: string): void;
}) {
  const titleId = useId();
  return (
    <section className={styles.section} aria-labelledby={titleId}>
      <h3 id={titleId} className={styles.heading}>
        {t("workbench.landed.title")}
      </h3>
      {isFailed && <ErrorMessage>{t("workbench.landed.error")}</ErrorMessage>}
      {isPending && !isFailed && <LoadingState>{t("workbench.landed.loading")}</LoadingState>}
      {!isPending && !isFailed && prs.length === 0 && <p className={styles.reason}>{t("workbench.landed.empty")}</p>}
      {prs.length > 0 && (
        <ul className={styles.list} aria-label={t("workbench.landed.title")}>
          {prs.map((pr) => (
            <li key={pr.sha}>
              <button
                type="button"
                className={pr.sha === selected ? `${styles.row} ${styles.selected} ${styles.landed}` : `${styles.row} ${styles.landed}`}
                aria-current={pr.sha === selected ? "true" : undefined}
                onClick={() => onSelect(pr.sha)}
              >
                <span className={styles.dot} aria-hidden="true" />
                <span className={styles.title}>{pr.subject}</span>
                <span className={styles.meta}>
                  {pr.version !== null && <Tag size="sm">{t("workbench.landed.version", { version: pr.version })}</Tag>}
                  <span className={styles.age}>{dayOf(pr.date)}</span>
                  <span className={styles.project}>{pr.sha.slice(0, 7)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {hasMore && (
        <span>
          <Button size="sm" variant="ghost" disabled={isMorePending} onClick={onMore}>
            {t("workbench.landed.more")}
          </Button>
        </span>
      )}
    </section>
  );
}

// `workbench` FR-27: a landed PR's « Récap » card (`project` BR-11), subject, body, version, date, « Voir la session », then its files.
export function LandedDetail({
  detail,
  isPending,
  error,
  recap,
  onBack,
  onExplore,
}: {
  detail: LandedPrDetail | undefined;
  isPending: boolean;
  error: string | null;
  recap: ReactNode;
  onBack(): void;
  onExplore(file: string | null): void;
}) {
  const pr = detail?.pr ?? null;
  return (
    <article className={styles.detail}>
      <BackButton onBack={onBack} />
      {isPending ? (
        <LoadingState>{t("workbench.page.loading")}</LoadingState>
      ) : error !== null ? (
        <ErrorMessage>{t("workbench.page.error", { message: error })}</ErrorMessage>
      ) : pr === null ? (
        <EmptyState>{t("workbench.landed.commitGone")}</EmptyState>
      ) : (
        <>
          {recap}
          <h2 className={styles.detailTitle}>{pr.subject}</h2>
          <dl className={styles.facts}>
            <dt>{t("workbench.landed.versionLabel")}</dt>
            <dd>{pr.version === null ? t("workbench.landed.noVersion") : t("workbench.landed.version", { version: pr.version })}</dd>
            <dt>{t("workbench.landed.date")}</dt>
            <dd>{dayOf(pr.date)}</dd>
            <dt>{t("workbench.detail.commit")}</dt>
            <dd className={styles.detailMono}>{pr.sha}</dd>
          </dl>
          {pr.body.trim() !== "" && <MessageMarkdown text={pr.body} />}
          <div className={styles.actions}>
            <SessionLink sessionId={pr.sessionId} />
          </div>
          <PrFiles files={detail?.files ?? null} goneText={t("workbench.landed.commitGone")} onExplore={onExplore} />
        </>
      )}
    </article>
  );
}

// `workbench` FR-05, FR-27: the session that produced the work, disabled while none is found.
function SessionLink({ sessionId }: { sessionId: string | null }) {
  return sessionId !== null ? (
    <Link className={styles.link} to={sessionLink(sessionId)}>
      {t("workbench.detail.session")}
    </Link>
  ) : (
    <Button size="sm" variant="quiet" disabled title={t("workbench.detail.noSession")}>
      {t("workbench.detail.session")}
    </Button>
  );
}

// `workbench` FR-28: the PR's files, their count, each a block folding or unfolding on a click on its header; `files` null:
// git no longer has the commit or the branch (`goneText`); FR-33: « Ouvrir dans l'explorateur » and a click on a file's path
// open the diff explorer.
export function PrFiles({ files, goneText, onExplore }: { files: PrFile[] | null; goneText: string; onExplore(file: string | null): void }) {
  if (files === null) return <p className={styles.reason}>{goneText}</p>;
  return (
    <section className={styles.section}>
      <div className={styles.filesHead}>
        <h3 className={styles.heading}>{tn("workbench.detail.files", files.length)}</h3>
        {files.length > 0 && (
          <Button size="sm" variant="quiet" onClick={() => onExplore(null)}>
            {t("workbench.files.explore")}
          </Button>
        )}
      </div>
      {files.map((f) => (
        <PrFileBlock key={f.file} file={f} onExplore={() => onExplore(f.file)} />
      ))}
    </section>
  );
}

function PrFileBlock({ file, onExplore }: { file: PrFile; onExplore(): void }) {
  const [isOpen, setOpen] = useState(() => !startsFolded(file));
  const bodyId = useId();
  const rows = useMemo(() => (isOpen ? diffRows(file.diff) : []), [isOpen, file.diff]);
  return (
    <div className={styles.fileBlock}>
      <div className={styles.fileHead}>
        <button
          type="button"
          className={styles.fold}
          aria-label={t(isOpen ? "workbench.files.fold" : "workbench.files.unfold")}
          aria-expanded={isOpen}
          aria-controls={isOpen ? bodyId : undefined}
          onClick={() => setOpen(!isOpen)}
        >
          {isOpen ? <ChevronDownIcon /> : <ChevronRightIcon />}
        </button>
        <button type="button" className={styles.filePath} title={t("workbench.files.explore")} onClick={onExplore}>
          {file.file}
        </button>
        {file.added === null || file.removed === null ? (
          <span className={styles.binary}>{t("workbench.files.binary")}</span>
        ) : (
          <span className={styles.counts}>
            <span className={styles.added}>+{file.added}</span>
            <span className={styles.removed}>−{file.removed}</span>
          </span>
        )}
      </div>
      {isOpen && (
        <div id={bodyId} className={styles.fileBody}>
          <DiffTable rows={rows} gapLabel={(count) => tn("workbench.files.gap", count)} />
          {file.isCut && <p className={styles.reason}>{t("workbench.files.cut")}</p>}
        </div>
      )}
    </div>
  );
}

// `workbench` FR-04, FR-11: « Merger » and « Lancer le merge », in an entry's detail and on its row of the landing queue (FR-25);
// `reasonId`: the detail's note of a missing or switched-off dev agent, said on hover where there is none.
export function LandButtons({
  entry,
  land,
  isLandPending,
  onLand,
  launch,
  isLaunchPending,
  onLaunch,
  reasonId,
}: {
  entry: LandingEntry;
  land: LandAvailability;
  isLandPending: boolean;
  onLand(): void;
  launch: LaunchAvailability;
  isLaunchPending: boolean;
  onLaunch(): void;
  reasonId?: string;
}) {
  const hasReason = land === "noAgent" || land === "agentOff";
  return (
    <>
      {land !== "hidden" && (
        <Button
          variant="primary"
          size="sm"
          disabled={land === "noAgent" || land === "requested" || isAsked(entry) || isLandPending}
          title={land === "noAgent" ? t("workbench.land.noAgent") : land === "agentOff" && reasonId === undefined ? t("workbench.land.agentOff") : undefined}
          aria-describedby={hasReason ? reasonId : undefined}
          onClick={onLand}
        >
          {t("workbench.land.button")}
        </Button>
      )}
      {launch !== "hidden" && (
        <Button
          variant={land === "hidden" || land === "noAgent" ? "primary" : "quiet"}
          size="sm"
          disabled={launch === "launched" || launch === "running" || isLaunchPending}
          title={launch === "launched" ? t("workbench.launch.launched") : launch === "running" ? t("workbench.launch.running") : undefined}
          onClick={onLaunch}
        >
          {t("workbench.launch.button")}
        </Button>
      )}
    </>
  );
}

// `workbench` FR-34: « Relancer l'agent dev ({n}) », its reason on hover while disabled.
const RELAUNCH_REASONS: Record<Exclude<RelaunchAvailability, "hidden" | "ready">, MessageKey> = {
  running: "workbench.launch.running",
  noAgent: "workbench.land.noAgent",
  agentOff: "workbench.relaunch.agentOff",
};

export function RelaunchButton({ availability, count, isPending, onRelaunch }: { availability: RelaunchAvailability; count: number; isPending: boolean; onRelaunch(): void }) {
  if (availability === "hidden") return null;
  const reason = availability === "ready" ? undefined : t(RELAUNCH_REASONS[availability]);
  return (
    <Button size="sm" variant="quiet" disabled={availability !== "ready" || isPending} title={reason} onClick={onRelaunch}>
      {t("workbench.relaunch.button", { count })}
    </Button>
  );
}

// `workbench` FR-25: the landing running now (a release train's worktrees, `session` BR-56), then the entries waiting, oldest
// first; « en attente » in mode « Auto », their land buttons otherwise; nothing when there is neither. FR-35: each waiting
// entry's checkbox and, while two or more wait, « Tout merger » or « Merger la sélection », whatever the mode.
export function LandingQueue({
  running,
  waiting,
  isAuto,
  actionsOf,
  isLandingRunning,
  isTrainPending,
  onTrain,
  relaunch,
}: {
  running: RunningLanding;
  waiting: LandingEntry[];
  isAuto: boolean;
  actionsOf(entry: LandingEntry): ReactNode;
  isLandingRunning: boolean;
  isTrainPending: boolean;
  onTrain(worktrees: string[]): void;
  relaunch: ReactNode;
}) {
  const titleId = useId();
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  if (running === null && waiting.length === 0) return null;
  const train = trainOf(waiting, checked);
  // « Merger la sélection » while two checked entries still wait, even every waiting one.
  const isSelection = waiting.filter((e) => checked.has(e.worktree)).length >= 2;
  const toggle = (worktree: string, isOn: boolean) =>
    setChecked((current) => {
      const next = new Set(current);
      if (isOn) next.add(worktree);
      else next.delete(worktree);
      return next;
    });
  return (
    <section className={styles.queue} aria-labelledby={titleId}>
      <div className={styles.queueHead}>
        <h3 id={titleId} className={styles.heading}>
          {t("workbench.queue.title")}
        </h3>
        <span className={styles.queueActions}>
          {waiting.length >= 2 && (
            <Button variant="primary" size="sm" disabled={isLandingRunning || isTrainPending} title={isLandingRunning ? t("workbench.launch.running") : undefined} onClick={() => onTrain(train)}>
              {t(isSelection ? "workbench.train.selection" : "workbench.train.all", { count: train.length })}
            </Button>
          )}
          {relaunch}
        </span>
      </div>
      <ol className={styles.queueList}>
        {running !== null && (
          <li className={styles.queueItem}>
            <Tag size="sm" color={statusColor("landing")}>
              {t("workbench.queue.running")}
            </Tag>
            <span className={styles.project}>{running.worktrees.join(", ")}</span>
            <Link className={styles.link} to={sessionLink(running.sessionId)}>
              {t("workbench.detail.session")}
            </Link>
          </li>
        )}
        {waiting.map((e) => (
          <li key={e.worktree} className={styles.queueItem}>
            <Checkbox checked={checked.has(e.worktree)} aria-label={t("workbench.train.check", { worktree: e.worktree })} onChange={(event) => toggle(e.worktree, event.target.checked)} />
            <span className={styles.project}>{e.worktree}</span>
            <span className={styles.queueSubject}>{e.subject}</span>
            {isAuto ? <Tag size="sm">{t("workbench.queue.waiting")}</Tag> : <span className={styles.actions}>{actionsOf(e)}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}

// `workbench` FR-03, FR-21: below 1100 px the detail takes the list's place, « Tout le Dashboard Projet » (or `label`) going back to it.
export function BackButton({ label = t("workbench.detail.back"), onBack }: { label?: string; onBack(): void }) {
  return (
    <span className={styles.back}>
      <Button size="sm" variant="ghost" onClick={onBack}>
        ← {label}
      </Button>
    </span>
  );
}

// `workbench` FR-03, FR-21: an address naming an entry, an idea or a to-do item the list no longer holds.
export function Gone({ text, backLabel, onBack }: { text: string; backLabel?: string; onBack(): void }) {
  return (
    <article className={styles.detail}>
      <BackButton label={backLabel} onBack={onBack} />
      <EmptyState>{text}</EmptyState>
    </article>
  );
}

// `workbench` FR-08: the ideas in the file's order, each with its title, scope and date.
export function IdeaList({ ideas, selected, onSelect }: { ideas: Idea[]; selected: string | null; onSelect(key: string): void }) {
  return (
    <ul className={styles.list} aria-label={t("workbench.ideas.label")}>
      {ideas.map((idea, i) => (
        <li key={`${String(i)}-${ideaKey(idea)}`}>
          <button type="button" className={ideaKey(idea) === selected ? `${styles.row} ${styles.selected} ${styles.idea}` : `${styles.row} ${styles.idea}`} aria-current={ideaKey(idea) === selected ? "true" : undefined} onClick={() => onSelect(ideaKey(idea))}>
            <span className={styles.dot} aria-hidden="true" />
            <span className={styles.title}>{ideaTitle(idea)}</span>
            <span className={styles.meta}>
              {idea.scope !== null && <span className={styles.project}>{idea.scope}</span>}
              <span className={styles.age}>{idea.date}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// `workbench` FR-09, FR-16, FR-23: one idea, « Lancer », « Confier au dev », which hands it to the project's dev agent, disabled
// with its reason while the project has none, and « Convertir en à-faire ».
export function IdeaDetail({
  idea,
  handOffBlock,
  isHandOffPending,
  isConvertPending,
  onLaunch,
  onHandOff,
  onConvert,
  onBack,
}: {
  idea: Idea;
  handOffBlock: string | null;
  isHandOffPending: boolean;
  isConvertPending: boolean;
  onLaunch(): void;
  onHandOff(): void;
  onConvert(): void;
  onBack(): void;
}) {
  return (
    <article className={styles.detail}>
      <BackButton onBack={onBack} />
      <h2 className={styles.detailTitle}>{ideaTitle(idea)}</h2>
      <dl className={styles.facts}>
        <dt>{t("workbench.idea.scope")}</dt>
        <dd className={styles.detailMono}>{idea.scope ?? t("workbench.idea.noScope")}</dd>
        <dt>{t("workbench.idea.date")}</dt>
        <dd>{idea.date}</dd>
      </dl>
      <p className={styles.text}>{idea.text}</p>
      <div className={styles.actions}>
        <Button variant="primary" size="sm" onClick={onLaunch}>
          {t("workbench.idea.launch")}
        </Button>
        <Button variant="quiet" size="sm" disabled={handOffBlock !== null || isHandOffPending} title={handOffBlock ?? undefined} onClick={onHandOff}>
          {t("workbench.handOff.button")}
        </Button>
        <Button variant="quiet" size="sm" disabled={isConvertPending} onClick={onConvert}>
          {t("workbench.idea.convert")}
        </Button>
      </div>
    </article>
  );
}
