import { useState } from "react";
import { diffRows, type CodeRow } from "../../../shared/lib/diffRows.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Checkbox } from "../../../shared/ui/Checkbox.tsx";
import { DiffTable } from "../../../shared/ui/DiffTable.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { FileIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Modal } from "../../../shared/ui/Modal.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import { stateOf, type Session } from "../data/sessionView.ts";
import type { FileDiff } from "../data/useFileDiffQuery.ts";
import type { FileStat } from "../data/useFileSummaryQuery.ts";
import type { ReviewComment } from "../data/useReview.ts";
import { LineCounts } from "./FileTree.tsx";
import { reviewTabsOf, type ReviewTab } from "./reviewView.ts";
import styles from "./ReviewPanel.module.css";

export interface ReviewPanelProps {
  session: Session;
  review: NonNullable<Session["review"]>;
  // FR-188: « {i} sur {n} » with « Suivante »; null when it is the only review.
  position: { index: number; count: number; onNext(): void } | null;
  onLater(): void;
  // FR-188: « Ce qui change pour l'utilisateur », its changelog entry.
  changelog: string[];
  // FR-190: the blueprint's Business decisions and stages; null while unknown.
  plan: { decisions: string[]; stages: { number: number; component: string; commit: string }[] } | null;
  // FR-188's « Le code »: the files with their lines, the one shown, its diff, the comments, « +a −b depuis ta review ».
  code: {
    files: FileStat[];
    file: string | null;
    onFile(path: string): void;
    diff: { data: FileDiff | undefined; isLoading: boolean; error: string | null };
    since: { added: number; removed: number } | null;
  };
  comments: ReviewComment[];
  onAddComment(comment: Pick<ReviewComment, "file" | "side" | "line" | "text">): void;
  onEditComment(id: string, text: string): void;
  onRemoveComment(id: string): void;
  // FR-188: without « Le code », « Voir les {n} fichiers » opens FR-56.
  onShowFiles(): void;
  isPending: boolean;
  onValidate(): void;
  onCorrections(points: string[], text: string, onSent: () => void): void;
}

// sessions-live FR-188 to FR-190, `session` BR-84: a session's review in « Ce qui est attendu ».
export function ReviewPanel(p: ReviewPanelProps) {
  const { session: s, review } = p;
  const tabs = reviewTabsOf(review.kind);
  const [tab, setTab] = useState<ReviewTab>("changes");
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [isAsking, setAsking] = useState(false);
  const isPlan = tabs === null;
  const shownTab = tabs?.includes(tab) ? tab : "changes";
  const toggle = (point: string, isOn: boolean) =>
    setChecked((current) => {
      const next = new Set(current);
      if (isOn) next.add(point);
      else next.delete(point);
      return next;
    });
  const askLabel = isPlan
    ? t("sessions.review.fixPlan")
    : p.comments.length > 0
      ? tn("sessions.review.askWithComments", p.comments.length)
      : t("sessions.review.ask");
  // The dock's head says a waiting review's reason (`awaitedOf`); a held entry's panel says it itself, a plan what it is,
  // each once.
  const headText = stateOf(s) === "awaiting-review" ? review.reason : null;
  const notes = [...new Set([headText === null ? review.reason : null, isPlan ? t("sessions.review.planReason") : null])].filter((n): n is string => n !== null && n !== headText);
  return (
    <div className={styles.panel}>
      <div className={styles.head}>
        {notes.map((note) => (
          <span key={note} className={styles.reason}>
            {note}
          </span>
        ))}
        {review.pass > 1 && <span className={styles.pass}>{t("sessions.review.pass", { pass: review.pass })}</span>}
        <span className={styles.spacer} />
        {p.position && (
          <>
            <span className={styles.muted}>{t("sessions.review.position", { index: p.position.index, count: p.position.count })}</span>
            <Button size="sm" variant="ghost" onClick={p.position.onNext}>
              {t("sessions.review.next")}
            </Button>
          </>
        )}
        <Button size="sm" variant="ghost" onClick={p.onLater}>
          {t("sessions.review.later")}
        </Button>
      </div>
      {/* FR-189: what came back, the run's recap standing for what changed. */}
      {review.pass > 1 && s.recap && (
        <section className={styles.part}>
          <h5 className={styles.title}>{t("sessions.review.fixed")}</h5>
          <p>{s.recap}</p>
        </section>
      )}
      {isPlan ? (
        <PlanParts plan={p.plan} />
      ) : (
        <>
          {tabs.length > 1 && (
            <Segmented
              label={t("sessions.review.tabs")}
              value={shownTab}
              onChange={setTab}
              options={[
                { value: "changes", label: review.points.length > 0 ? t("sessions.review.tabChangesCount", { count: review.points.length }) : t("sessions.review.tabChanges") },
                {
                  value: "code",
                  label: p.code.since ? t("sessions.review.tabCodeSince", p.code.since) : tn("sessions.review.tabCode", p.code.files.length || s.touchedFiles.length),
                },
              ]}
            />
          )}
          {shownTab === "changes" ? (
            <>
              {review.points.length > 0 && (
                <section className={styles.part}>
                  <h5 className={styles.title}>{t("sessions.review.pick")}</h5>
                  {review.points.map((point) => (
                    <label key={point} className={styles.check}>
                      <Checkbox checked={checked.has(point)} onChange={(event) => toggle(point, event.target.checked)} />
                      <span>{point}</span>
                    </label>
                  ))}
                </section>
              )}
              <section className={styles.part}>
                <h5 className={styles.title}>{t("sessions.review.forUser")}</h5>
                {p.changelog.length > 0 ? p.changelog.map((line) => <p key={line}>{line}</p>) : <p className={styles.muted}>{s.recap ?? t("sessions.review.noChangelog")}</p>}
              </section>
            </>
          ) : (
            <CodeTab {...p} />
          )}
        </>
      )}
      {tabs?.length === 1 && s.touchedFiles.length > 0 && (
        <span>
          <Button size="sm" variant="ghost" onClick={p.onShowFiles}>
            <FileIcon />
            {tn("sessions.review.showFiles", s.touchedFiles.length)}
          </Button>
        </span>
      )}
      <div className={styles.actions}>
        <Button variant="primary" size="sm" disabled={p.isPending} onClick={p.onValidate}>
          {t(isPlan ? "sessions.review.validatePlan" : s.landingEntry?.isHeld ? "sessions.review.validateMerge" : "sessions.review.validate")}
        </Button>
        <Button size="sm" disabled={p.isPending} onClick={() => setAsking(true)}>
          {askLabel}
        </Button>
      </div>
      {isAsking && (
        <CorrectionsDialog
          isPlan={isPlan}
          points={review.points.filter((point) => checked.has(point))}
          comments={p.comments}
          isPending={p.isPending}
          onClose={() => setAsking(false)}
          onSend={(text) =>
            p.onCorrections(isPlan ? [] : review.points.filter((point) => checked.has(point)), text, () => {
              setAsking(false);
              setChecked(new Set());
            })
          }
        />
      )}
    </div>
  );
}

// FR-190: the blueprint's Business decisions as written, and its stages.
function PlanParts({ plan }: { plan: ReviewPanelProps["plan"] }) {
  if (plan === null) return <p className={styles.muted}>{t("sessions.review.planUnknown")}</p>;
  return (
    <>
      <section className={styles.part}>
        <h5 className={styles.title}>{t("sessions.review.planDecisions")}</h5>
        <ul className={styles.list}>
          {plan.decisions.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      </section>
      <section className={styles.part}>
        <h5 className={styles.title}>{tn("sessions.review.planStages", plan.stages.length)}</h5>
        <ol className={styles.list}>
          {plan.stages.map((stage) => (
            <li key={stage.number}>
              <b>{stage.component}</b> · <span className={styles.mono}>{stage.commit}</span>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

// FR-188: the files changed, the one shown in « Unifié », a changed line taking the person's comment.
function CodeTab({ code, comments, onAddComment, onEditComment, onRemoveComment }: ReviewPanelProps) {
  // The line edited: its file, the commit's diff it sits in (`part`), its side and number, so that another file, another
  // commit's diff or the other side's same number never shows its editor.
  const [editing, setEditing] = useState<{ file: string; part: number; side: ReviewComment["side"]; line: number; id: string | null; text: string } | null>(null);
  const file = code.file;
  const sideOf = (row: CodeRow): ReviewComment["side"] => (row.new === null ? "old" : "new");
  const lineOf = (row: CodeRow) => row.new ?? row.old ?? 0;
  const isEditing = (part: number, side: ReviewComment["side"], line: number) => editing !== null && editing.file === file && editing.part === part && editing.side === side && editing.line === line;
  const save = () => {
    if (editing === null || editing.text.trim() === "") return;
    if (editing.id === null) onAddComment({ file: editing.file, side: editing.side, line: editing.line, text: editing.text.trim() });
    else onEditComment(editing.id, editing.text.trim());
    setEditing(null);
  };
  const editor = (
    <div className={styles.comment}>
      <TextArea aria-label={t("sessions.review.comment")} rows={2} value={editing?.text ?? ""} onChange={(event) => setEditing((e) => e && { ...e, text: event.target.value })} />
      <span className={styles.commentActions}>
        <Button size="sm" variant="primary" disabled={editing?.text.trim() === ""} onClick={save}>
          {t("sessions.review.commentSave")}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
          {t("sessions.review.cancel")}
        </Button>
      </span>
    </div>
  );
  const parts = code.diff.data ? [...code.diff.data.commits.map((c) => c.diff), code.diff.data.uncommitted?.diff ?? null].filter((text): text is string => text !== null) : [];
  return (
    <div className={styles.code}>
      <ul className={styles.files}>
        {code.files.map((f) => (
          <li key={f.file}>
            <button type="button" className={styles.file} aria-current={f.file === file} title={f.file} onClick={() => code.onFile(f.file)}>
              <span className={styles.fileName}>{f.file.split("/").pop()}</span>
              <LineCounts added={f.added} removed={f.removed} />
            </button>
          </li>
        ))}
      </ul>
      <div className={styles.diff}>
        {code.diff.isLoading && !code.diff.data && <LoadingState>{t("sessions.diff.loading")}</LoadingState>}
        {code.diff.error !== null && <ErrorMessage>{code.diff.error || t("sessions.diff.error")}</ErrorMessage>}
        {code.diff.data && parts.length === 0 && <p className={styles.muted}>{t("sessions.diff.empty")}</p>}
        {file !== null &&
          parts.map((text, i) => (
            <DiffTable
              key={i}
              rows={diffRows(text)}
              gapLabel={(count) => tn("sessions.files.gap", count)}
              line={{
                label: (row) => t(sideOf(row) === "old" ? "sessions.review.commentLineOld" : "sessions.review.commentLine", { line: lineOf(row) }),
                onPick: (row) => setEditing({ file, part: i, side: sideOf(row), line: lineOf(row), id: null, text: "" }),
                below: (row) => {
                  const side = sideOf(row);
                  const line = lineOf(row);
                  const own = comments.filter((c) => c.file === file && c.side === side && c.line === line);
                  const isHere = isEditing(i, side, line);
                  if (own.length === 0 && !isHere) return null;
                  return (
                    <>
                      {own.map((c) =>
                        isHere && editing?.id === c.id ? (
                          <div key={c.id}>{editor}</div>
                        ) : (
                          <div key={c.id} className={styles.comment}>
                            <b>{t("sessions.review.yourComment")}</b>
                            <span>{c.text}</span>
                            <span className={styles.commentActions}>
                              <Button size="sm" onClick={() => setEditing({ file, part: i, side, line, id: c.id, text: c.text })}>
                                {t("sessions.review.commentEdit")}
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => onRemoveComment(c.id)}>
                                {t("sessions.review.commentRemove")}
                              </Button>
                            </span>
                          </div>
                        ),
                      )}
                      {isHere && editing?.id === null && editor}
                    </>
                  );
                },
              }}
            />
          ))}
      </div>
    </div>
  );
}

// FR-189: the points checked, the line comments and a free text, sent as one reply (`session` BR-84); a plan's text alone.
function CorrectionsDialog({
  isPlan,
  points,
  comments,
  isPending,
  onClose,
  onSend,
}: {
  isPlan: boolean;
  points: string[];
  comments: ReviewComment[];
  isPending: boolean;
  onClose(): void;
  onSend(text: string): void;
}) {
  const [text, setText] = useState("");
  const isEmpty = points.length === 0 && comments.length === 0 && text.trim() === "";
  return (
    <Modal
      title={t(isPlan ? "sessions.review.fixPlan" : "sessions.review.ask")}
      closeLabel={t("sessions.review.cancel")}
      onClose={onClose}
      footer={
        <span className={styles.actions}>
          <Button variant="primary" size="sm" disabled={isEmpty || isPending} onClick={() => onSend(text.trim())}>
            {t("sessions.review.send")}
          </Button>
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t("sessions.review.cancel")}
          </Button>
        </span>
      }
    >
      <div className={styles.panel}>
        {points.length > 0 && (
          <ul className={styles.list}>
            {points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        )}
        {comments.length > 0 && (
          <ul className={styles.list}>
            {comments.map((c) => (
              <li key={c.id}>
                <span className={styles.mono}>{t(c.side === "old" ? "sessions.review.commentAtOld" : "sessions.review.commentAt", { file: c.file, line: c.line })}</span> — {c.text}
              </li>
            ))}
          </ul>
        )}
        <TextArea aria-label={t("sessions.review.freeText")} placeholder={t("sessions.review.freeText")} rows={4} value={text} onChange={(event) => setText(event.target.value)} />
      </div>
    </Modal>
  );
}
