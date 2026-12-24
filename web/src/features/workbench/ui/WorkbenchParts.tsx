import { useId, useMemo, useState, type ReactNode } from "react";
import { Link, useHref, useLinkClickHandler } from "react-router";
import type { components } from "../../../api/schema.d.ts";
import { diffRows } from "../../../shared/lib/diffRows.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button, ButtonLink } from "../../../shared/ui/Button.tsx";
import { Checkbox } from "../../../shared/ui/Checkbox.tsx";
import { DiffTable } from "../../../shared/ui/DiffTable.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { ChevronDownIcon, ChevronRightIcon, DatabaseIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { MessageMarkdown } from "../../sessions/ui/MessageMarkdown.tsx";
import { startsFolded, type PrFile } from "./prFiles.ts";
import { QueueCard, QueueList, QueueNote, QueueRow, QueueRunning, type QueueFold } from "./QueueCard.tsx";
import { goesAlone, testTagOf } from "./testQueue.ts";
import { heldTextOf, isRetained, isTrainable, queueCount, statusColor, statusLabel, statusOf, trainOf, type LandingEntry, type LaunchAvailability, type ReviewSession, type RunningLanding } from "./workbenchView.ts";
import styles from "./WorkbenchParts.module.css";

export const sessionLink = (sessionId: string) => `/?session=${encodeURIComponent(sessionId)}`;

// FR-25, FR-75: a session opened from a queue, drawn as a button.
export function SessionButton({ sessionId, children }: { sessionId: string; children: ReactNode }) {
  const to = sessionLink(sessionId);
  const onClick = useLinkClickHandler<HTMLAnchorElement>(to);
  return (
    <ButtonLink size="sm" href={useHref(to)} onClick={onClick}>
      {children}
    </ButtonLink>
  );
}

// `project` BR-63: a branch with a migration; its ticket's number, in both queues.
export const MigrationTag = () => (
  <Tag size="sm" icon={<DatabaseIcon />}>
    {t("workbench.testQueue.migration")}
  </Tag>
);
export const TicketNumber = ({ number }: { number: number | null }) => (number === null ? null : <span className={styles.queueId}>#{number}</span>);

// `workbench` FR-03 to FR-07: one entry's facts, its body as Claude's Markdown, and its actions.
export function EntryDetail({
  entry,
  launch,
  testedBranch,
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
  launch: LaunchAvailability;
  // FR-83: the branch under test in the checkout.
  testedBranch: string | null;
  isLaunchPending: boolean;
  onLaunch(): void;
  onOpenFolder(): void;
  onRemove(): void;
  // Absent in a ticket's detail (FR-48), which closes itself.
  onBack?: () => void;
  // FR-33: the diff explorer on the PR's changes, on that file, or on the first one when null.
  onExplore(file: string | null): void;
}) {
  const status = statusOf(entry);
  // FR-42: its place in « File de test » in the place of « Prêt ».
  const place = testTagOf(entry);
  return (
    <article className={styles.detail}>
      {onBack && <BackButton onBack={onBack} />}
      {recap}
      <h2 className={styles.detailTitle}>{entry.subject}</h2>
      <dl className={styles.facts}>
        <dt>{t("workbench.detail.status")}</dt>
        <dd>
          <Tag size="sm" color={place?.color ?? statusColor(status)}>
            {place?.label ?? statusLabel(status)}
          </Tag>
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
        <LaunchButton launch={launch} testedBranch={testedBranch} isPending={isLaunchPending} onLaunch={onLaunch} />
        {status !== "on_base" && (
          <>
            <SessionLink sessionId={entry.sessionId} />
            {/* `project` BR-57: freed for a test, it has no folder. */}
            {entry.freedAt === null && (
              <Button size="sm" variant="quiet" onClick={onOpenFolder}>
                {t("workbench.detail.openFolder")}
              </Button>
            )}
          </>
        )}
        <Button size="sm" variant="danger" onClick={onRemove}>
          {t("workbench.remove.button")}
        </Button>
      </div>
      {status === "on_base" && (
        <p className={styles.launched}>
          <span className={styles.launchedText}>{t("workbench.detail.onBase")}</span>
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
  onBack?: () => void;
  onExplore(file: string | null): void;
}) {
  const pr = detail?.pr ?? null;
  return (
    <article className={styles.detail}>
      {onBack && <BackButton onBack={onBack} />}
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

// `workbench` FR-11: « Lancer le merge », in an entry's detail and on its row of the landing queue (FR-25); FR-83: disabled
// while the checkout is on `testedBranch`.
export function LaunchButton({ launch, testedBranch, isPending, onLaunch }: { launch: LaunchAvailability; testedBranch: string | null; isPending: boolean; onLaunch(): void }) {
  if (launch === "hidden") return null;
  return (
    <Button
      variant="quiet"
      size="sm"
      disabled={launch !== "ready" || isPending}
      title={launch === "launched" ? t("workbench.launch.launched") : launch === "running" ? t("workbench.launch.running") : launch === "testing" && testedBranch !== null ? t("workbench.launch.testing", { branch: testedBranch }) : undefined}
      onClick={onLaunch}
    >
      {t("workbench.launch.button")}
    </Button>
  );
}

// `workbench` FR-25: « File de merge », shown while a landing runs, an entry waits or a session can be archived: the landing
// running now (a release train's worktrees, `session` BR-56), then the entries waiting, oldest first, each with its state and
// its « Lancer le merge », whatever the mode. FR-35: each waiting entry's checkbox, but an « Échec » one's, and, while one or more wait, « Tout merger »
// or « Merger la sélection », whatever the mode. FR-83: `untested`, while the project has a « File de test »: its waiting
// entries all skip their test.
export function LandingQueue({
  fold,
  running,
  waiting,
  actionsOf,
  reviewSessionOf,
  isLandingRunning,
  isTrainPending,
  onTrain,
  archive,
  untested,
}: {
  fold: QueueFold;
  running: RunningLanding;
  waiting: LandingEntry[];
  actionsOf(entry: LandingEntry): ReactNode;
  // FR-75: the session « Relire » opens, an entry registered again after a conflict included; null when none.
  reviewSessionOf(entry: LandingEntry): ReviewSession;
  isLandingRunning: boolean;
  isTrainPending: boolean;
  onTrain(worktrees: string[]): void;
  // FR-51: the project's merged sessions to archive (`session` BR-58).
  archive: { count: number; isPending: boolean; onArchive(): void };
  untested: {
    // The branch the checkout is on, its worktree's name; null: none under test.
    tested: { branch: string; name: string } | null;
    isMergeAuto: boolean;
    numberOf(entry: LandingEntry): number | null;
    // The worktree on its way to « File de test »; `isBusy`: an action of that queue under way.
    movingWorktree: string | null;
    isBusy: boolean;
    onToTest(entry: LandingEntry): void;
  } | null;
}) {
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const train = trainOf(waiting, checked);
  // « Merger la sélection » while two checked entries still wait, even every waiting one; a held one never counts (FR-75), nor a « Échec » one.
  const isSelection = waiting.filter((e) => checked.has(e.worktree) && isTrainable(e)).length >= 2;
  const toggle = (worktree: string, isOn: boolean) =>
    setChecked((current) => {
      const next = new Set(current);
      if (isOn) next.add(worktree);
      else next.delete(worktree);
      return next;
    });
  const tested = untested?.tested ?? null;
  return (
    <QueueCard
      title={t("workbench.queue.title")}
      count={queueCount(running, waiting)}
      dot={running === null ? null : "pulse"}
      fold={fold}
      actions={
        <>
          {archive.count > 0 && (
            <Button size="sm" disabled={archive.isPending} onClick={archive.onArchive}>
              {t("workbench.queue.archive", { count: archive.count })}
            </Button>
          )}
          {train.length > 0 && (
            <Button variant="primary" size="sm" disabled={isLandingRunning || isTrainPending || tested !== null} title={isLandingRunning ? t("workbench.launch.running") : tested !== null ? t("workbench.launch.testing", { branch: tested.branch }) : undefined} onClick={() => onTrain(train)}>
              {t(isSelection ? "workbench.train.selection" : "workbench.train.all", { count: train.length })}
            </Button>
          )}
        </>
      }
    >
      {running !== null && (
        <QueueRunning
          label={t("workbench.queue.running")}
          tag={
            <Tag size="sm" color={statusColor("landing")}>
              {t("workbench.queue.running")}
            </Tag>
          }
          names={running.worktrees.join(", ")}
          action={<SessionButton sessionId={running.sessionId}>{t("workbench.detail.session")}</SessionButton>}
        />
      )}
      {waiting.length > 0 && (
        <QueueList>
          {waiting.map((e) => {
            const isHeld = isRetained(e);
            const reviewer = isHeld ? reviewSessionOf(e) : null;
            const isMoving = untested?.movingWorktree === e.worktree;
            return (
              <QueueRow
                key={e.worktree}
                lead={
                  e.status === "failed" ? (
                    <span />
                  ) : (
                    <Checkbox
                      checked={!isHeld && checked.has(e.worktree)}
                      disabled={isHeld}
                      aria-label={t("workbench.train.check", { worktree: e.worktree })}
                      onChange={(event) => toggle(e.worktree, event.target.checked)}
                    />
                  )
                }
                name={e.worktree}
                tags={
                  <>
                    <Tag size="sm" color={statusColor(statusOf(e))}>
                      {statusLabel(statusOf(e))}
                    </Tag>
                    {untested !== null && (
                      <>
                        <Tag size="sm">{t("workbench.testQueue.untested")}</Tag>
                        {e.migrations.length > 0 && <MigrationTag />}
                        <TicketNumber number={untested.numberOf(e)} />
                      </>
                    )}
                  </>
                }
                // FR-75: a held entry says why, and « Relire » opens its session's review (`project` BR-20).
                subject={isHeld ? heldTextOf(e, reviewer?.isCorrecting === true) : e.subject}
                isHeld={isHeld}
                notes={
                  untested !== null &&
                  !isHeld && (
                    <>
                      {tested !== null && <QueueNote>{t(goesAlone(e, untested.isMergeAuto) ? "workbench.testQueue.waitsForTestThenMerges" : "workbench.testQueue.waitsForTest", { branch: tested.name })}</QueueNote>}
                      {e.migrations.length > 0 && !goesAlone(e, untested.isMergeAuto) && <QueueNote isWarning>{t("workbench.testQueue.untestedMigration")}</QueueNote>}
                    </>
                  )
                }
                actions={
                  <>
                    <RereadButton reviewer={reviewer} />
                    {actionsOf(e)}
                    {untested !== null && e.status !== "failed" && (
                      <Button size="sm" variant="ghost" disabled={untested.isBusy} aria-busy={isMoving} onClick={() => untested.onToTest(e)}>
                        {isMoving && <StatusDot tone="pulse" />}
                        {t("workbench.testQueue.toQueue")}
                      </Button>
                    )}
                  </>
                }
              />
            );
          })}
        </QueueList>
      )}
    </QueueCard>
  );
}

// FR-75: « Relire » on a held entry's row; while its corrections pass works there is nothing to review: none until its next
// footer.
export const RereadButton = ({ reviewer }: { reviewer: ReviewSession }) => (reviewer === null || reviewer.isCorrecting ? null : <SessionButton sessionId={reviewer.id}>{t("workbench.queue.reread")}</SessionButton>);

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
