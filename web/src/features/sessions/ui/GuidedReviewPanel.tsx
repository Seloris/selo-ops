import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { EditorSettings } from "../../../shared/lib/codeEditor.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { CodeEditor } from "../../../shared/ui/CodeEditor.tsx";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { EyeIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import type { GuidedReviewFile } from "../data/useGuidedReview.ts";
import { editedLinesOf, fileViewsOf, finishBlockOf, guidedGroupsOf, keptCommentsOf, lineChanges, nameOf, nextToReadOf, progressOf, railText, type FileView, type GuidedFile, type GuidedReview, type LaunchedReview, type PendingMap } from "./guidedView.ts";
import styles from "./GuidedReviewPanel.module.css";

// The longest comment (`session` BR-97).
const COMMENT_MAX = 4000;

export interface GuidedReviewPanelProps {
  review: GuidedReview;
  // The file shown, by its path, and its content once read.
  path: string | null;
  file: { data: GuidedReviewFile | undefined; error: string | null; onRetry(): void };
  // FR-225: this browser's pending edits: every file's, then the shown one's, null when none; `isStale`: made on a version
  // the session has since rewritten.
  pending: PendingMap;
  edits: string | null;
  isStale: boolean;
  // The comment as written, and whether Selo Ops does not keep it as it is; the first file whose comment is not kept.
  comment: string;
  isCommentUnkept: boolean;
  unkeptPath: string | null;
  settings: EditorSettings;
  isPhone: boolean;
  isPending: boolean;
  // Why the session takes no reply now (`session` BR-28, BR-54), null when it does: what sends one is disabled, the reason
  // under it; a validation and a comment send nothing. `endBlock`: the same for « Terminer la relecture ».
  block: string | null;
  endBlock: string | null;
  // FR-247: where a merged work's corrections go; null for any other.
  mergedNote: string | null;
  // « Annuler la relecture » of a launched review nothing was sent of; null otherwise.
  onCancelReview: (() => void) | null;
  onPick(path: string): void;
  onEdit(content: string): void;
  onCancelEdits(): void;
  onTakeEdits(): void;
  onComment(text: string): void;
  onKeep(): void;
  onDrop(): void;
  onValidate(): void;
  onSend(): void;
  onFinish(): void;
}

// sessions-live FR-224 to FR-229, `session` BR-96 to BR-100: a session's guided review, in the centre's place of the
// thread: what the session tested, the files to read one by one in the editor, then the comments sent or the review ended.
export function GuidedReviewPanel(p: GuidedReviewPanelProps) {
  const { review } = p;
  const [isRailShown, setRailShown] = useState(false);
  const listed = review.files.find((f) => f.path === p.path);
  const main = listed !== undefined && <FileReview key={listed.path} {...p} listed={listed} />;
  const rail = (
    <Rail
      files={review.files}
      path={p.path}
      onPick={(path) => {
        p.onPick(path);
        setRailShown(false);
      }}
    />
  );
  return (
    <div className={styles.panel}>
      {/* A launched review (`session` BR-110) tested nothing: « non lancé » would say so of the work. */}
      {!review.isLaunched && <Checks checks={review.checks} />}
      {p.mergedNote !== null && <p className={styles.muted}>{p.mergedNote}</p>}
      {review.isResuming ? <Resuming files={review.files} /> : !review.isWaiting && <p className={styles.muted}>{t("sessions.guided.busy")}</p>}
      <Progress files={review.files} />
      {p.isPhone ? (
        // FR-229: the rail folds into the progress and « Voir les fichiers · {N} ».
        <>
          <div className={styles.railToggle}>
            <Button variant="ghost" aria-expanded={isRailShown} onClick={() => setRailShown((shown) => !shown)}>
              {isRailShown ? t("sessions.guided.hideFiles") : t("sessions.guided.showFiles", { count: review.files.length })}
            </Button>
          </div>
          {isRailShown ? rail : main}
        </>
      ) : (
        <div className={styles.split}>
          {rail}
          <div className={styles.main}>{main}</div>
        </div>
      )}
      <Foot {...p} />
    </div>
  );
}

// FR-224: « Tests », « Navigateur », each with its result; « non lancé » for a browser test the session did not run.
function Checks({ checks }: { checks: GuidedReview["checks"] }) {
  const line = (label: string, check: GuidedReview["checks"]["tests"]) => (
    <>
      <dt>{label}</dt>
      <dd>
        {check === null ? (
          <span className={styles.muted}>{t("sessions.guided.checks.none")}</span>
        ) : (
          <>
            <Tag size="sm" color={check.isOk ? "var(--done)" : "var(--land-failed)"}>
              {t(check.isOk ? "sessions.guided.checks.ok" : "sessions.guided.checks.failed")}
            </Tag>
            <span>{check.line}</span>
          </>
        )}
      </dd>
    </>
  );
  return (
    <dl className={styles.checks}>
      {line(t("sessions.guided.checks.tests"), checks.tests)}
      {line(t("sessions.guided.checks.browser"), checks.browser)}
    </dl>
  );
}

// FR-228: « La session reprend tes retours », each one under its file.
function Resuming({ files }: { files: readonly GuidedFile[] }) {
  return (
    <section className={styles.part}>
      <h4 className={styles.resumingTitle}>{t("sessions.guided.resuming")}</h4>
      {files.map(
        (f) =>
          f.comment?.state === "sent" && (
            <blockquote key={f.path} className={styles.quote}>
              <b className={styles.mono} title={f.path}>
                {nameOf(f.path)}
              </b>
              <span>{f.comment.text}</span>
            </blockquote>
          ),
      )}
      <p className={styles.muted}>{t("sessions.guided.resumingHint")}</p>
    </section>
  );
}

// FR-225: one segment per file, « {v} validés · {c} commentés · {r} à relire » under it.
function Progress({ files }: { files: readonly GuidedFile[] }) {
  return (
    <div className={styles.progress}>
      <div className={styles.bar} style={{ "--n": files.length } as CSSProperties} aria-hidden="true">
        {files.map((f) => (
          <i key={f.path} data-state={f.state} />
        ))}
      </div>
      <span className={styles.muted}>{t("sessions.guided.progress", progressOf(files))}</span>
    </div>
  );
}

// FR-225: the files by component, each with its state, any of them a click away.
function Rail({ files, path, onPick }: { files: readonly GuidedFile[]; path: string | null; onPick(path: string): void }) {
  return (
    <nav aria-label={t("sessions.guided.files")}>
      <ol className={styles.rail}>
        {guidedGroupsOf(files).map((group) => (
          <li key={group.label}>
            <span className={styles.group}>{group.label}</span>
            <ol className={styles.rail}>
              {group.files.map((f) => (
                <li key={f.path}>
                  <button type="button" className={styles.railItem} data-state={f.state} title={f.path} aria-current={f.path === path || undefined} onClick={() => onPick(f.path)}>
                    <span className={styles.railName}>{nameOf(f.path)}</span>
                    <span className={styles.railState}>{railText(f)}</span>
                  </button>
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ol>
    </nav>
  );
}

// FR-229: on a phone, the buttons stacked, full width, the primary one first.
function Actions({ isPhone, primary, others }: { isPhone: boolean; primary: ReactNode; others: ReactNode }) {
  return isPhone ? (
    <div className={styles.stack}>
      {primary}
      {others}
    </div>
  ) : (
    <div className={styles.actions}>
      {others}
      <span className={styles.spacer} />
      {primary}
    </div>
  );
}

// FR-225, FR-226: the file, the session's line on it, the person's comment and its answer, the editor, then what they do.
function FileReview(p: GuidedReviewPanelProps & { listed: GuidedFile }) {
  const { listed, review, file } = p;
  const { data } = file;
  const canAct = review.isWaiting && !p.isPending && data !== undefined && !p.isStale;
  // From one file to the next, its head in sight.
  const head = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Braces: Chrome's scrollIntoView returns a promise, which React would take for the effect's cleanup.
    head.current?.scrollIntoView({ block: "nearest" });
  }, []);
  const marked = data?.content == null || p.edits === null ? 0 : editedLinesOf(data.content, p.edits).length;
  const { comment } = listed;
  const isKept = comment?.state === "kept";
  const hasNext = nextToReadOf(review.files, listed.path) !== null;
  return (
    <div className={styles.file}>
      <div ref={head} className={styles.fileHead}>
        <Tag size="sm" color={KIND_COLORS[listed.kind]}>
          {t(`sessions.guided.kind.${listed.kind}`)}
        </Tag>
        <span className={`${styles.mono} ${styles.path}`}>{listed.path}</span>
        {listed.from !== null && <span className={`${styles.muted} ${styles.path}`}>{t("sessions.guided.renamedFrom", { path: listed.from })}</span>}
        <span className={styles.spacer} />
        {marked > 0 && (
          <Tag size="sm" color="var(--mark)">
            {tn("sessions.guided.editedLines", marked)}
          </Tag>
        )}
      </div>
      {listed.line && <p className={styles.muted}>{listed.line}</p>}
      {comment !== null && !isKept && (
        <blockquote className={styles.quote}>
          <b>{t("sessions.guided.yourComment")}</b>
          <span>{comment.text}</span>
        </blockquote>
      )}
      {listed.answer !== null && (
        <blockquote className={`${styles.quote} ${styles.answer}`}>
          <b>{t("sessions.guided.answer")}</b>
          <span>{listed.answer}</span>
        </blockquote>
      )}
      {data !== undefined ? (
        <FileContent {...p} data={data} canEdit={canAct} />
      ) : file.error !== null ? (
        <div className={styles.part}>
          <ErrorMessage>{file.error}</ErrorMessage>
          <span>
            <Button size="sm" onClick={file.onRetry}>
              {t("sessions.guided.retry")}
            </Button>
          </span>
        </div>
      ) : (
        <LoadingState>{t("sessions.guided.loading")}</LoadingState>
      )}
      {review.isWaiting && (
        <>
          <label className={styles.part}>
            <span className={styles.group}>{t("sessions.guided.comment")}</span>
            <TextArea rows={2} isGrowing maxLength={COMMENT_MAX} value={p.comment} placeholder={t("sessions.guided.commentPlaceholder")} onChange={(event) => p.onComment(event.target.value)} />
          </label>
          {isKept && !p.isCommentUnkept && <p className={styles.keptLine}>{t(comment.hasEdits ? "sessions.guided.keptWithEdits" : "sessions.guided.kept")}</p>}
          <Actions
            isPhone={p.isPhone}
            primary={
              <Button variant="primary" disabled={!canAct || (listed.state === "validated" && p.edits === null && p.comment.trim() === "")} onClick={p.onValidate}>
                {t(hasNext ? "sessions.guided.validateNext" : "sessions.guided.validateLast")}
              </Button>
            }
            others={
              <>
                <Button disabled={!canAct || !p.isCommentUnkept} onClick={p.onKeep}>
                  {t("sessions.guided.keep")}
                </Button>
                {isKept && (
                  <Button disabled={!canAct} onClick={p.onDrop}>
                    {t("sessions.guided.drop")}
                  </Button>
                )}
                {p.edits !== null && (
                  <Button disabled={!canAct} onClick={p.onCancelEdits}>
                    {t("sessions.guided.cancelEdits")}
                  </Button>
                )}
              </>
            }
          />
        </>
      )}
    </div>
  );
}

const KIND_COLORS: Record<GuidedFile["kind"], string> = { new: "var(--delta-add)", changed: "var(--delta-change)", deleted: "var(--delta-remove)" };

// FR-226: the editor, a diff for a file that existed or changed since the person's reading; a deleted file as it was,
// read-only; none for a file with no text to show.
function FileContent(p: GuidedReviewPanelProps & { data: GuidedReviewFile; canEdit: boolean }) {
  const { data } = p;
  const [picked, setPicked] = useState<{ hash: string; view: FileView } | null>(null);
  // « Côte à côte » or « En ligne » in the diff's tab bar, from « Différences » (`settings` BR-36) until switched here.
  const [diff, setDiff] = useState<EditorSettings["diff"] | null>(null);
  const settings = { ...p.settings, diff: diff ?? p.settings.diff };
  const stale = p.isStale && p.review.isWaiting && (
    <div className={styles.stale} role="status">
      <span>{t(data.content === null ? "sessions.guided.staleUnreadable" : "sessions.guided.stale")}</span>
      <span className={styles.actions}>
        {data.content !== null && (
          <Button size="sm" disabled={p.isPending} onClick={p.onTakeEdits}>
            {t("sessions.guided.staleTake")}
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={p.isPending} onClick={p.onCancelEdits}>
          {t("sessions.guided.staleDrop")}
        </Button>
      </span>
    </div>
  );
  if (data.content === null) {
    const former = data.unreadable === "deleted" ? data.base : null;
    return (
      <>
        {stale}
        <p className={styles.muted}>{t(`sessions.guided.unreadable.${data.unreadable ?? "binary"}`)}</p>
        {former !== null && (
          <div className={styles.editor}>
            <CodeEditor path={data.path} value={former} settings={settings} isReadOnly label={t("sessions.guided.editorLabelReadOnly", { path: data.path })} />
          </div>
        )}
      </>
    );
  }
  const value = p.edits ?? data.content;
  const { views, first } = fileViewsOf(data);
  // A new version opens on its own first view.
  const view = picked !== null && picked.hash === data.hash && views.includes(picked.view) ? picked.view : first;
  const before = { since: data.seen, changes: data.base, whole: null };
  const viewLabel = (v: FileView) => (v === "whole" ? t("sessions.guided.view.whole") : t(`sessions.guided.view.${v}`, lineChanges(before[v] ?? "", value)));
  return (
    <>
      {stale}
      {views.length > 1 && (
        <div className={styles.views}>
          <Segmented label={t("sessions.guided.views")} value={view} onChange={(v) => setPicked({ hash: data.hash, view: v })} options={views.map((v) => ({ value: v, label: viewLabel(v) }))} />
        </div>
      )}
      <div className={styles.editor}>
        <CodeEditor
          key={`${data.hash}:${view}`}
          path={data.path}
          value={value}
          original={before[view] ?? undefined}
          settings={settings}
          isReadOnly={!p.canEdit}
          label={t(p.canEdit ? "sessions.guided.editorLabel" : "sessions.guided.editorLabelReadOnly", { path: data.path })}
          marked={editedLinesOf(data.content, value)}
          onChange={p.onEdit}
          diffBar={{
            tab: t(view === "since" ? "sessions.guided.diffTab.since" : "sessions.guided.diffTab.changes", { name: nameOf(data.path) }),
            label: t("sessions.guided.diffLayout"),
            sideLabel: t("sessions.guided.diffSide"),
            inlineLabel: t("sessions.guided.diffInline"),
            onChange: setDiff,
          }}
        />
      </div>
    </>
  );
}

// FR-228: « Envoyer {n} retours » from the first comment kept, « Terminer la relecture » once nothing waits, why it does not
// under it.
function Foot(p: GuidedReviewPanelProps) {
  const { files, isWaiting } = p.review;
  const [isCancelAsked, setCancelAsked] = useState(false);
  if (!isWaiting) return null;
  const count = keptCommentsOf(files).length;
  const finishBlock = finishBlockOf(files, p.pending, p.unkeptPath);
  const unkept = p.unkeptPath === null ? null : t("sessions.guided.unkept", { name: nameOf(p.unkeptPath) });
  const reason = (count > 0 ? p.block : p.endBlock) ?? finishBlock;
  const finish = (
    <Button variant={finishBlock === null ? "primary" : undefined} disabled={p.isPending || p.endBlock !== null || finishBlock !== null} onClick={p.onFinish}>
      {t("sessions.guided.finish")}
    </Button>
  );
  const send = count > 0 && (
    <Button variant="primary" disabled={p.isPending || p.block !== null} onClick={p.onSend}>
      {tn("sessions.guided.send", count)}
    </Button>
  );
  return (
    <div className={styles.foot}>
      <Actions
        isPhone={p.isPhone}
        primary={send || finish}
        others={
          <>
            {send && finish}
            {p.onCancelReview !== null && (
              <Button variant="ghost" disabled={p.isPending} onClick={() => setCancelAsked(true)}>
                {t("sessions.guidedLaunch.cancelReview")}
              </Button>
            )}
          </>
        }
      />
      {unkept !== null && <p className={styles.muted}>{unkept}</p>}
      {reason !== null && reason !== unkept && <p className={styles.muted}>{reason}</p>}
      <ConfirmDialog
        isOpen={isCancelAsked && p.onCancelReview !== null}
        title={t("sessions.guidedLaunch.cancelTitle")}
        message={t("sessions.guidedLaunch.cancelMessage")}
        confirmLabel={t("sessions.guidedLaunch.cancelReview")}
        cancelLabel={t("sessions.guided.aloneCancel")}
        isPending={p.isPending}
        error={null}
        onConfirm={() => {
          setCancelAsked(false);
          p.onCancelReview?.();
        }}
        onCancel={() => setCancelAsked(false)}
      />
    </div>
  );
}

// sessions-live FR-246: a launched review while its list is rebuilt, or why it could not be.
export function LaunchedReviewPanel(p: { review: LaunchedReview; isPhone: boolean; isPending: boolean; retryBlock: string | null; onRetry(): void; onCancel(): void }) {
  const { review } = p;
  if (review.state === "preparing")
    return (
      <div className={styles.panel}>
        <LoadingState>{t("sessions.guidedLaunch.preparing")}</LoadingState>
        {review.fileCount > 0 && <p className={styles.muted}>{tn("sessions.files.count", review.fileCount)}</p>}
        <Actions
          isPhone={p.isPhone}
          primary={null}
          others={
            <Button disabled={p.isPending} onClick={p.onCancel}>
              {t("sessions.guidedLaunch.cancel")}
            </Button>
          }
        />
      </div>
    );
  return (
    <div className={styles.panel}>
      <ErrorMessage>{t("sessions.guidedLaunch.failed")}</ErrorMessage>
      <p>{t(`sessions.guidedLaunch.failure.${review.failure ?? "run_failed"}`)}</p>
      {review.detail !== null && <p className={`${styles.muted} ${styles.mono} ${styles.path}`}>{review.detail}</p>}
      <Actions
        isPhone={p.isPhone}
        primary={null}
        others={
          <>
            <Button variant="primary" disabled={p.isPending || p.retryBlock !== null} onClick={p.onRetry}>
              {t("sessions.guidedLaunch.retry")}
            </Button>
            <Button disabled={p.isPending} onClick={p.onCancel}>
              {t("sessions.guidedLaunch.close")}
            </Button>
          </>
        }
      />
      {p.retryBlock !== null && <p className={styles.muted}>{p.retryBlock}</p>}
    </div>
  );
}

// FR-245: « Lancer une relecture guidée » as a button, its reason on hover when disabled.
export function GuidedLaunchButton({ reason, isPending, onLaunch }: { reason: string | null; isPending: boolean; onLaunch(): void }) {
  return (
    <Button size="sm" disabled={isPending || reason !== null} title={reason ?? undefined} onClick={onLaunch}>
      <EyeIcon />
      {t("sessions.actions.guidedReview")}
    </Button>
  );
}

// FR-228: the question « Finir sans moi » of « Plus d'actions » asks first.
export function GuidedFinishDialog({ isOpen, title, message, isPending, onConfirm, onCancel }: { isOpen: boolean; title: string; message: string; isPending: boolean; onConfirm(): void; onCancel(): void }) {
  return (
    <ConfirmDialog
      isOpen={isOpen}
      title={title}
      message={message}
      confirmLabel={t("sessions.guided.alone")}
      confirmVariant="primary"
      cancelLabel={t("sessions.guided.aloneCancel")}
      isPending={isPending}
      error={null}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
