import { useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router";
import { formatAge } from "../../../shared/lib/formatAge.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { CheckIcon, FolderIcon, WarningIcon } from "../../../shared/ui/icons.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import { AttachButton, AttachmentDrop, AttachmentPreview } from "../../sessions/ui/Attachments.tsx";
import { InstanceHandOver, type HandOverState } from "../../sessions/ui/InstanceHandOver.tsx";
import { placeText } from "../../sessions/ui/instanceText.ts";
import { useAttachments, type Attachments, type UploadAttachment } from "../../sessions/ui/useAttachments.ts";
import { QueueCard, QueueList, QueueNote, QueueRank, QueueRow, type QueueFold } from "./QueueCard.tsx";
import { actionsOfTest, agentAtWork, blockToneOf, dotOf, failureText, freeBlockText, instanceStateText, stateText, testCount, testWaitingOf, TONE_COLOR, updateText, waitingTitle, type Queue, type TestAction, type UnderTest } from "./testQueue.ts";
import { heldTextOf, isRetained, type LandingEntry, type ReviewSession } from "./workbenchView.ts";
import { MigrationTag, RereadButton, SessionButton, sessionLink, TicketNumber } from "./WorkbenchParts.tsx";
import parts from "./WorkbenchParts.module.css";
import styles from "./TestQueue.module.css";

const AGE_UNITS = { s: "s", min: "min", h: "h", d: "j" };
// `project` BR-61.
const PROBLEM_MAX = 2000;

// FR-80, FR-82: an amber notice about migrations, each named; `children`: its button.
export function MigrationNotice({ title, text, after, migrations, children }: { title: string; text?: string; after?: string; migrations: readonly string[]; children?: ReactNode }) {
  return (
    <div className={styles.warn}>
      <WarningIcon />
      <div className={styles.warnText}>
        <b>{title}</b>
        {text !== undefined && <span>{text}</span>}
        {migrations.map((name) => (
          <code key={name}>{name}</code>
        ))}
        {after !== undefined && <span>{after}</span>}
      </div>
      {children}
    </div>
  );
}

// What the page is doing on the queue: one action at a time, its button busy, the others disabled.
export type TestQueueBusy = { action: TestAction | "test" | "merge-untested" | "to-queue"; worktree: string } | null;

function BusyButton({ isBusy, isBlocked, title, onClick, variant, children }: { isBusy: boolean; isBlocked: boolean; title?: string | undefined; onClick(): void; variant: "primary" | "quiet" | "ghost"; children: ReactNode }) {
  return (
    <Button size="sm" variant={variant} disabled={isBusy || isBlocked} aria-busy={isBusy} title={title} onClick={onClick}>
      {isBusy && <StatusDot tone="pulse" />}
      {children}
    </Button>
  );
}

const VARIANT: Record<TestAction, "primary" | "quiet" | "ghost"> = { validate: "primary", problem: "quiet", abandon: "ghost", relaunch: "primary", retest: "quiet", resume: "quiet" };

// `workbench` FR-77 to FR-82: « File de test », at the left of « File de merge », shown even empty:
// the main checkout's branch, what an abandoned branch left in the database, the branch taken, then those waiting.
export function TestQueue({
  fold,
  queue,
  entries,
  baseBranch,
  now,
  busy,
  donePending,
  leavingNext,
  numberOf,
  recapOf,
  reviewSessionOf,
  onTest,
  onMergeUntested,
  onAction,
  onProblem,
  onUpload,
  onMigrationsDone,
  handOverOf,
}: {
  fold: QueueFold;
  queue: Queue;
  entries: LandingEntry[];
  // The project's, where no entry says it.
  baseBranch: string;
  now: number;
  busy: TestQueueBusy;
  // The abandoned branch whose « C'est fait » is on its way.
  donePending: string | null;
  // The branches that skip their test and merge once the one validated is (FR-83).
  leavingNext: string[];
  // Its ticket's number, its work's recap.
  numberOf(entry: LandingEntry): number | null;
  recapOf(entry: LandingEntry): string | null;
  reviewSessionOf(entry: LandingEntry): ReviewSession;
  onTest(entry: LandingEntry): void;
  onMergeUntested(entry: LandingEntry): void;
  onAction(entry: LandingEntry, action: Exclude<TestAction, "problem">): void;
  // Null once sent, else why it was not.
  onProblem(entry: LandingEntry, text: string, attachments: string[]): Promise<string | null>;
  // Stores one file attached to the problem (`session` BR-55).
  onUpload: UploadAttachment;
  onMigrationsDone(branch: string): void;
  // FR-85: a waiting session's « Tu peux prendre la main ».
  handOverOf(waiting: Queue["waiting"][number]): HandOverState;
}) {
  // FR-81: kept while the queue is folded, and with its refusal; for the branch it was written on alone.
  const [problem, setProblem] = useState<{ branch: string; text: string; error: string | null } | null>(null);
  const attachments = useAttachments(onUpload);
  const { underTest, abandoned, checkoutBranch } = queue;
  const waiting = testWaitingOf(entries);
  const count = testCount(queue, entries);
  const taken = underTest === null ? undefined : entries.find((e) => e.branch === underTest.branch);
  const takenName = taken?.worktree ?? underTest?.branch ?? "";
  const [first, ...others] = waiting;

  const row = (e: LandingEntry, isNext: boolean) => (
    <WaitingRow
      key={e.worktree}
      entry={e}
      isNext={isNext}
      // FR-79: none during a test, nor before a failed merge is settled; disabled during a merge.
      test={underTest === null ? { afterMerge: null } : underTest.state === "merging" ? { afterMerge: takenName } : null}
      number={numberOf(e)}
      busy={busy}
      reviewer={isRetained(e) ? reviewSessionOf(e) : null}
      onTest={() => onTest(e)}
      onMergeUntested={() => onMergeUntested(e)}
    />
  );
  const foot =
    underTest === null || waiting.length === 0
      ? null
      : underTest.state === "merging"
        ? [...(leavingNext.length === 0 ? [] : [tn("workbench.testQueue.footUntested", leavingNext.length, { names: leavingNext.join(", ") })]), t("workbench.testQueue.footMerging", { next: first?.worktree ?? "" })].join(" ")
        : t(underTest.state === "merge-failed" ? "workbench.testQueue.footFailed" : "workbench.testQueue.footTesting");
  return (
    <QueueCard
      title={t("workbench.testQueue.title")}
      count={count}
      dot={dotOf(underTest, now)}
      fold={fold}
      actions={
        <span className={styles.checkout} title={t("workbench.testQueue.checkoutHint")}>
          <FolderIcon />
          <span>
            {t("workbench.testQueue.checkout")} <b>{checkoutBranch ?? t("workbench.testQueue.checkoutNone")}</b>
          </span>
        </span>
      }
    >
      {abandoned.map((a) => (
        <MigrationNotice key={a.branch} title={t("workbench.testQueue.abandoned.title")} text={tn("workbench.testQueue.abandoned.text", a.migrations.length, { branch: a.worktree })} migrations={a.migrations}>
          <Button size="sm" disabled={donePending !== null} aria-busy={donePending === a.branch} onClick={() => onMigrationsDone(a.branch)}>
            {t("workbench.testQueue.abandoned.done")}
          </Button>
        </MigrationNotice>
      ))}
      {underTest !== null && (
        <TakenBlock
          underTest={underTest}
          entry={taken}
          name={takenName}
          baseBranch={taken?.baseBranch ?? baseBranch}
          isBack={checkoutBranch !== underTest.branch}
          number={taken === undefined ? null : numberOf(taken)}
          recap={taken === undefined ? null : recapOf(taken)}
          reviewer={taken !== undefined && isRetained(taken) ? reviewSessionOf(taken) : null}
          now={now}
          busy={busy}
          problem={problem?.branch === underTest.branch ? problem : null}
          attachments={attachments}
          onProblemEdit={(text) => {
            // Cancelled, or opened anew: the files of another problem never go with this one.
            if (text === null || problem?.branch !== underTest.branch) attachments.clear();
            setProblem(text === null ? null : { branch: underTest.branch, text, error: null });
          }}
          onProblemSend={(entry, text) =>
            void onProblem(entry, text, attachments.ids).then((error) => {
              if (error === null) attachments.clear();
              setProblem((current) => (error === null ? null : current && { ...current, error }));
            })
          }
          onAction={onAction}
        />
      )}
      {queue.waiting.length > 0 && (
        <>
          <h4 className={styles.sub}>{t("workbench.testQueue.sessions", { count: queue.waiting.length })}</h4>
          <QueueList>
            {queue.waiting.map((w) => (
              <WaitingSession key={w.sessionId} waiting={w} now={now} state={handOverOf(w)} />
            ))}
          </QueueList>
        </>
      )}
      {count === 0 && queue.waiting.length === 0 && <EmptyState>{t("workbench.testQueue.empty")}</EmptyState>}
      {underTest === null && first !== undefined && (
        <>
          <h4 className={styles.sub}>{t("workbench.testQueue.next")}</h4>
          <QueueList>{row(first, true)}</QueueList>
        </>
      )}
      {(underTest === null ? others : waiting).length > 0 && (
        <>
          <h4 className={styles.sub}>{t("workbench.testQueue.then", { count: (underTest === null ? others : waiting).length })}</h4>
          <QueueList>{(underTest === null ? others : waiting).map((e) => row(e, false))}</QueueList>
        </>
      )}
      {foot !== null && <p className={styles.foot}>{foot}</p>}
    </QueueCard>
  );
}

const Reread = ({ reviewer }: { reviewer: ReviewSession }) =>
  // While its corrections pass works there is nothing to review (FR-75).
  reviewer === null || reviewer.isCorrecting ? null : (
    <Link className={parts.link} to={sessionLink(reviewer.id)}>
      {t("workbench.queue.reread")}
    </Link>
  );

function WaitingRow({
  entry: e,
  isNext,
  test,
  number,
  busy,
  reviewer,
  onTest,
  onMergeUntested,
}: {
  entry: LandingEntry;
  isNext: boolean;
  // Null: « Tester » absent; `afterMerge`: disabled until that branch is merged.
  test: { afterMerge: string | null } | null;
  number: number | null;
  busy: TestQueueBusy;
  reviewer: ReviewSession;
  onTest(): void;
  onMergeUntested(): void;
}) {
  const block = e.test?.freeBlock ?? null;
  const isBusy = (action: "test" | "merge-untested") => busy?.action === action && busy.worktree === e.worktree;
  const busyTitle = busy === null ? undefined : t("workbench.testQueue.blocked.busy");
  return (
    <QueueRow
      lead={<QueueRank rank={e.test?.rank} />}
      name={e.worktree}
      tags={
        <>
          {e.migrations.length > 0 && <MigrationTag />}
          <TicketNumber number={number} />
        </>
      }
      subject={isRetained(e) ? heldTextOf(e, reviewer?.isCorrecting === true) : e.subject}
      isHeld={isRetained(e)}
      notes={!isRetained(e) && block !== null && <QueueNote>{freeBlockText(block)}</QueueNote>}
      actions={
        isRetained(e) ? (
          <RereadButton reviewer={reviewer} />
        ) : (
          <>
            {test !== null && block === null && (
              <BusyButton
                variant={isNext ? "primary" : "quiet"}
                isBusy={isBusy("test")}
                isBlocked={busy !== null || test.afterMerge !== null}
                title={test.afterMerge !== null ? t("workbench.testQueue.afterMerge", { branch: test.afterMerge }) : busyTitle}
                onClick={onTest}
              >
                {t("workbench.testQueue.test")}
              </BusyButton>
            )}
            <BusyButton variant="ghost" isBusy={isBusy("merge-untested")} isBlocked={busy !== null} title={busyTitle} onClick={onMergeUntested}>
              {t("workbench.testQueue.mergeUntested")}
            </BusyButton>
          </>
        )
      }
    />
  );
}

// FR-85: a session whose browser test waits for the app's one instance.
function WaitingSession({ waiting: w, now, state }: { waiting: Queue["waiting"][number]; now: number; state: HandOverState }) {
  if (w.wait === null) return null;
  return (
    <QueueRow
      lead={<QueueRank rank={w.wait.rank} />}
      name={waitingTitle(w)}
      tags={<TicketNumber number={w.ticketId} />}
      subject={t("workbench.testQueue.sessionSince", { age: formatAge(Math.max(0, now - Date.parse(w.wait.since)), AGE_UNITS) })}
      isHeld={false}
      notes={state.error !== null && <QueueNote isWarning>{state.error}</QueueNote>}
      actions={
        <>
          <SessionButton sessionId={w.sessionId}>{t("workbench.detail.session")}</SessionButton>
          <InstanceHandOver wait={w.wait} state={state} />
        </>
      }
    />
  );
}

// FR-78, FR-81: the branch taken, in its state's tone.
function TakenBlock({
  underTest: u,
  entry,
  name,
  baseBranch,
  isBack,
  number,
  recap,
  reviewer,
  now,
  busy,
  problem,
  attachments,
  onProblemEdit,
  onProblemSend,
  onAction,
}: {
  underTest: UnderTest;
  // Undefined while its entry is being written: nothing to act on.
  entry: LandingEntry | undefined;
  name: string;
  baseBranch: string;
  // The checkout off the branch again.
  isBack: boolean;
  number: number | null;
  recap: string | null;
  reviewer: ReviewSession;
  now: number;
  busy: TestQueueBusy;
  problem: { text: string; error: string | null } | null;
  attachments: Attachments;
  onProblemEdit(text: string | null): void;
  onProblemSend(entry: LandingEntry, text: string): void;
  onAction(entry: LandingEntry, action: Exclude<TestAction, "problem">): void;
}) {
  const color = TONE_COLOR[blockToneOf(u, now)];
  // FR-78: in the place of « En test » or « À retester », else beside the update or the correction under way.
  const instanceText = instanceStateText(u);
  const isInstanceState = instanceText !== null && (u.state === "testing" || u.state === "retest");
  const shownState = isInstanceState ? instanceText : stateText(u.state, baseBranch);
  const age = formatAge(now - Date.parse(u.since), AGE_UNITS);
  const agent = agentAtWork(u, now) ?? (u.sessionId !== null && (u.state === "updating" || u.state === "correcting") ? "stopped" : null);
  const session = u.sessionId === null ? null : (
    <Link className={parts.link} to={sessionLink(u.sessionId)}>
      {t("workbench.detail.session")}
    </Link>
  );
  const actions = entry === undefined ? [] : actionsOfTest(u, { isHeld: isRetained(entry), now });
  // The form gives way to an agent at work, its text kept.
  const isReporting = problem !== null && entry !== undefined && actions.some((a) => a.action === "problem" && a.blocked === null);
  const button = ({ action, blocked }: (typeof actions)[number]) =>
    entry !== undefined && (
      <BusyButton
        key={action}
        variant={VARIANT[action]}
        isBusy={busy?.action === action && busy.worktree === entry.worktree}
        isBlocked={busy !== null || blocked !== null}
        title={busy !== null ? t("workbench.testQueue.blocked.busy") : blocked === null ? undefined : t(`workbench.testQueue.blocked.${blocked}`)}
        onClick={() => (action === "problem" ? onProblemEdit("") : onAction(entry, action))}
      >
        {action === "validate" && <CheckIcon />}
        {t(`workbench.testQueue.action.${action}`)}
      </BusyButton>
    );
  return (
    <section className={styles.now} style={{ "--tone": color } as CSSProperties} aria-label={shownState}>
      <div className={styles.line}>
        <span className={styles.name}>{name}</span>
        <Tag size="sm" color={color} isWrapping={isInstanceState}>
          {shownState}
        </Tag>
        {instanceText !== null && !isInstanceState && <Tag size="sm" isWrapping>{instanceText}</Tag>}
        {u.passes >= 2 && <Tag size="sm">{t("workbench.ticket.passage", { n: u.passes })}</Tag>}
        {entry !== undefined && entry.migrations.length > 0 && <MigrationTag />}
        <TicketNumber number={number} />
        <span className={styles.age}>{t(u.state === "retest" ? "workbench.testQueue.fixedAgo" : u.state === "merging" ? "workbench.testQueue.validatedAgo" : u.state === "merge-failed" ? "workbench.testQueue.failedAgo" : "workbench.testQueue.since", { age })}</span>
      </div>
      {entry !== undefined && <p className={styles.subject}>{entry.subject}</p>}
      {u.state === "updating" && u.failure === null && <p className={styles.recap}>{updateText(u, baseBranch)}</p>}
      {u.state === "updating" && u.conflicts.length > 0 && (
        <ul className={styles.files}>
          {u.conflicts.map((file) => (
            <li key={file}>{file}</li>
          ))}
        </ul>
      )}
      {u.instance !== null && isInstanceState && (
        <p className={styles.recap}>
          {[t(u.instance.state === "lent" ? "workbench.testQueue.instance.lentNote" : "workbench.testQueue.instance.waitingNote"), u.instance.rank === null ? null : placeText({ rank: u.instance.rank })].filter(Boolean).join(" · ")}
        </p>
      )}
      {u.restartFailure !== null && (
        <p className={`${styles.subject} ${styles.amber}`}>
          {t("workbench.testQueue.instance.restartFailed", { reason: u.restartFailure })}{" "}
          <Link className={parts.link} to="/servers">
            {t("workbench.testQueue.instance.seeServers")}
          </Link>
        </p>
      )}
      {(u.state === "testing" || u.state === "merge-failed") && recap !== null && !isReporting && <p className={styles.recap}>{recap}</p>}
      {u.state === "correcting" && u.problem !== null && <blockquote className={styles.quote}>{u.problem}</blockquote>}
      {u.state === "correcting" && u.problemFiles.length > 0 && (
        <ul className={styles.attached} aria-label={t("sessions.attach.files")}>
          {u.problemFiles.map((f) => (
            <li key={f.id}>
              <AttachmentPreview {...f} />
            </li>
          ))}
        </ul>
      )}
      {u.state === "retest" && !isReporting && (
        <p className={styles.recap}>
          {u.fix === null ? t("workbench.testQueue.fixUnknown") : t("workbench.testQueue.fix", { recap: u.fix })}
          {session !== null && <> · {session}</>}
        </p>
      )}
      {u.failure !== null && (u.state === "updating" || u.state === "retest" || u.state === "merge-failed") && <p className={styles.subject}>{t(`workbench.testQueue.failure.${u.state}`, { reason: failureText(u.failure) })}</p>}
      {agent !== null && (u.state === "updating" || u.state === "correcting") && (
        <p className={styles.agent}>
          <StatusDot tone={agent === "working" ? "pulse" : agent === "waiting" ? "warn" : "idle"} />
          <span>
            {t(agent === "working" ? `workbench.testQueue.agent.${u.state}` : `workbench.testQueue.agent.${agent}`)}
            {session !== null && <> · {session}</>}
          </span>
        </p>
      )}
      {u.state === "merging" && (
        <ol className={styles.steps}>
          <li>
            <CheckIcon />
            {t("workbench.testQueue.step.validated")}
          </li>
          <li>
            {isBack ? <CheckIcon /> : <StatusDot tone="pulse" />}
            {t("workbench.testQueue.step.back", { base: baseBranch })}
          </li>
          <li>
            <StatusDot tone={isBack ? "pulse" : "off"} />
            <span>
              {t("workbench.testQueue.step.merge", { base: baseBranch })}
              {session !== null && <> · {session}</>}
            </span>
          </li>
        </ol>
      )}
      {entry !== undefined && isRetained(entry) && (
        <p className={`${styles.subject} ${styles.amber}`}>
          {heldTextOf(entry, reviewer?.isCorrecting === true)} <Reread reviewer={reviewer} />
        </p>
      )}
      {isReporting && entry !== undefined ? (
        <>
          <AttachmentDrop attachments={attachments}>
            <Field label={t("workbench.testQueue.problem.label")} error={problem.error === null ? null : t("workbench.testQueue.problem.failed", { reason: problem.error })}>
              {(control) => <TextArea {...control} rows={4} maxLength={PROBLEM_MAX} autoFocus disabled={busy?.action === "problem"} value={problem.text} onChange={(event) => onProblemEdit(event.target.value)} />}
            </Field>
          </AttachmentDrop>
          <p className={styles.note}>{t("workbench.testQueue.problem.hint", { branch: u.branch })}</p>
          <div className={parts.actions}>
            <AttachButton attachments={attachments} disabled={busy?.action === "problem"} />
            <span className={styles.grow} />
            <Button size="sm" disabled={busy?.action === "problem"} onClick={() => onProblemEdit(null)}>
              {t("workbench.testQueue.problem.cancel")}
            </Button>
            <BusyButton variant="primary" isBusy={busy?.action === "problem"} isBlocked={busy !== null || attachments.isStoring || problem.text.trim() === ""} onClick={() => onProblemSend(entry, problem.text.trim())}>
              {t("workbench.testQueue.problem.send")}
            </BusyButton>
          </div>
        </>
      ) : (
        actions.length > 0 && (
          <div className={parts.actions}>
            {actions.filter((a) => a.action !== "abandon").map(button)}
            <span className={styles.grow} />
            {actions.filter((a) => a.action === "abandon").map(button)}
          </div>
        )
      )}
    </section>
  );
}
