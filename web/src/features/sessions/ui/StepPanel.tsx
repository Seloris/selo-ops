import { useState, type CSSProperties, type ReactNode } from "react";
import type { EditorSettings } from "../../../shared/lib/codeEditor.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { CodeEditor } from "../../../shared/ui/CodeEditor.tsx";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import type { StepFile } from "../data/useStep.ts";
import { canSendReply } from "./reply.ts";
import { editedLinesOf, endSummaryOf, fileViewsOf, lineChanges, planGroupsOf, progressOf, railText, type FileView, type StepPlan, type StepPlanFile } from "./stepView.ts";
import styles from "./StepPanel.module.css";

export interface StepPanelProps {
  step: StepPlan;
  // FR-228: the session's state and step while it verifies, null when unknown.
  verification: string | null;
  // FR-225, FR-226: the file the session waits on, read once per version.
  file: { data: StepFile | undefined; isLoading: boolean; error: string | null; onRetry(): void };
  // FR-225: the person's pending edits of that file, null when none.
  edits: string | null;
  // FR-226: the feedback the person sent last, shown while the session rewrites its file.
  lastFeedback: { n: number | null; text: string } | null;
  settings: EditorSettings;
  isPhone: boolean;
  isPending: boolean;
  // Why the session takes no reply now (`session` BR-28, BR-54: « Mode CLI désactivé dans Réglages »…), null when it does:
  // every action that sends one is disabled, the reason under them.
  block: string | null;
  onEdit(content: string): void;
  onCancelEdits(): void;
  onValidate(): void;
  onFeedback(text: string, onSent: () => void): void;
  onChange(isAccepted: boolean): void;
}

// sessions-live FR-224 to FR-229, `session` BR-96 to BR-100: a step-by-step session's view, in the centre's place of the
// thread: its plan to validate, the file it waits on in the editor, a plan change, the verification once every file is
// validated, and while it works, where it is.
export function StepPanel(p: StepPanelProps) {
  const { step } = p;
  const [isPlanShown, setPlanShown] = useState(false);
  if (step.wait === "plan") return <PlanView {...p} />;
  if (step.wait === "change") return <ChangeView {...p} />;
  if (step.step === "done") return <DoneView {...p} />;
  const current = step.files.find((f) => f.n === step.current);
  const main = isPlanShown ? (
    <PlanList files={step.files} reused={step.reused} />
  ) : step.wait === "file" ? (
    <FileView {...p} />
  ) : (
    <WorkingView {...p} current={current} />
  );
  // FR-229: on a phone, the plan folds into the progress and « Voir le plan · {N} fichiers ».
  return (
    <div className={styles.panel}>
      <Progress files={step.files} isWaiting={step.wait !== null} />
      {p.isPhone ? (
        <>
          <div className={styles.planToggle}>
            <Button variant="ghost" onClick={() => setPlanShown((shown) => !shown)}>
              {isPlanShown ? t("sessions.stepView.hidePlan") : tn("sessions.stepView.showPlanCount", step.files.length)}
            </Button>
          </div>
          {main}
        </>
      ) : (
        <div className={styles.split}>
          <nav className={styles.railBox} aria-label={t("sessions.stepView.rail.label")}>
            <Rail files={step.files} />
            <Button size="sm" variant="ghost" onClick={() => setPlanShown((shown) => !shown)}>
              {isPlanShown ? t("sessions.stepView.hidePlan") : t("sessions.stepView.showPlan")}
            </Button>
          </nav>
          <div className={styles.main}>{main}</div>
        </div>
      )}
    </div>
  );
}

// FR-225: one segment per file, « {v} validés · {w} à valider · {a} à venir » under it.
function Progress({ files, isWaiting }: { files: readonly StepPlanFile[]; isWaiting: boolean }) {
  const progress = progressOf(files);
  return (
    <div className={styles.progress}>
      <div className={styles.bar} style={{ "--n": files.length } as CSSProperties} aria-hidden="true">
        {files.map((f) => (
          <i key={f.n} data-state={f.state} data-waiting={(f.state === "current" && isWaiting) || undefined} />
        ))}
      </div>
      <span className={styles.muted}>{t("sessions.stepView.progress", progress)}</span>
    </div>
  );
}

const kindTag = (kind: StepPlanFile["kind"]) => (
  <Tag size="sm" color={kind === "new" ? "var(--delta-add)" : "var(--delta-change)"}>
    {t(`sessions.stepView.kind.${kind}`)}
  </Tag>
);
const nameOf = (path: string) => path.split("/").pop() ?? path;

// FR-225: the plan as a rail, each file with its state.
function Rail({ files }: { files: readonly StepPlanFile[] }) {
  return (
    <ol className={styles.rail}>
      {planGroupsOf(files).map((group) => (
        <li key={group.label}>
          <span className={styles.group}>{group.label}</span>
          <ol className={styles.rail}>
            {group.files.map((f) => (
              <li key={f.n} className={styles.railItem} data-state={f.state} title={f.path} aria-current={f.state === "current" ? "step" : undefined}>
                <span className={styles.railMark}>{f.state === "validated" ? "✓" : f.n}</span>
                <span className={styles.mono}>{nameOf(f.path)}</span>
                <span className={styles.railState}>{railText(f)}</span>
              </li>
            ))}
          </ol>
        </li>
      ))}
    </ol>
  );
}

// FR-224: the plan grouped as « Tests » then each component, each file numbered with its path, its kind and its line;
// « Réutilisé sans changement » beside it.
function PlanList({ files, reused, added = [] }: { files: readonly StepPlanFile[]; reused: StepPlan["reused"]; added?: readonly string[] }) {
  return (
    <div className={styles.planBox}>
      <div className={styles.plan}>
        {planGroupsOf(files).map((group) => (
          <section key={group.label} className={styles.part}>
            <h5 className={styles.group}>{group.label}</h5>
            <ol className={styles.planList}>
              {group.files.map((f) => (
                <li key={f.n} className={styles.planItem} data-added={added.includes(f.path) || undefined}>
                  <span className={styles.number}>{f.n}</span>
                  <span className={`${styles.mono} ${styles.path}`}>{f.path}</span>
                  {kindTag(f.kind)}
                  {f.line && <p className={styles.line}>{f.line}</p>}
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
      {reused.length > 0 && (
        <section className={`${styles.part} ${styles.reused}`}>
          <h5 className={styles.group}>{t("sessions.stepView.reused")}</h5>
          {reused.map((r) => (
            <p key={r.path} className={styles.line} title={r.line || undefined}>
              <span className={styles.mono}>{r.path}</span>
            </p>
          ))}
        </section>
      )}
    </div>
  );
}

// A feedback's field and « Envoyer le retour » (FR-224, FR-225); the actions after it, the primary one first on a phone.
function useFeedbackField({ label, placeholder, isPending, onSend }: { label: string; placeholder?: string; isPending: boolean; onSend(text: string, onSent: () => void): void }) {
  const [text, setText] = useState("");
  return {
    field: (
      <label className={styles.part}>
        <span className={styles.group}>{label}</span>
        <TextArea rows={2} isGrowing value={text} placeholder={placeholder} onChange={(event) => setText(event.target.value)} />
      </label>
    ),
    send: (
      <Button key="send" disabled={isPending || !canSendReply(text)} onClick={() => onSend(text.trim(), () => setText(""))}>
        {t("sessions.stepView.send")}
      </Button>
    ),
  };
}

const isBlocked = (p: Pick<StepPanelProps, "isPending" | "block">) => p.isPending || p.block !== null;

function Actions({ isPhone, primary, others, block }: { isPhone: boolean; primary: ReactNode; others: ReactNode[]; block: string | null }) {
  const buttons = isPhone ? (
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
  return (
    <>
      {buttons}
      {block !== null && <p className={styles.muted}>{block}</p>}
    </>
  );
}

// FR-224: « Plan de dev · {N} fichiers, dans cet ordre », then « Un changement dans le plan ? ».
function PlanView(p: StepPanelProps) {
  const feedback = useFeedbackField({ label: t("sessions.stepView.plan.feedback"), isPending: isBlocked(p), onSend: p.onFeedback });
  return (
    <div className={styles.panel}>
      <h4 className={styles.title}>{tn("sessions.stepView.plan.title", p.step.files.length)}</h4>
      <PlanList files={p.step.files} reused={p.step.reused} />
      {feedback.field}
      <p className={styles.muted}>{t("sessions.stepView.plan.feedbackHint")}</p>
      <Actions
        isPhone={p.isPhone}
        block={p.block}
        primary={
          <Button key="validate" variant="primary" disabled={isBlocked(p)} onClick={p.onValidate}>
            {t("sessions.stepView.plan.validate")}
          </Button>
        }
        others={[feedback.send]}
      />
    </div>
  );
}

// FR-225, FR-226: the file the session waits on, its path, kind and line, the editor (its diff for a file that existed or
// a version after a feedback), the lines the person changed, then the feedback and the validation.
function FileView(p: StepPanelProps) {
  const { file, step } = p;
  const data = file.data;
  const [view, setView] = useState<{ key: string; view: FileView } | null>(null);
  // FR-226: « Côte à côte » or « En ligne » in the diff's tab bar, from « Différences » (`settings` BR-36) until switched here.
  const [diff, setDiff] = useState<EditorSettings["diff"] | null>(null);
  const feedback = useFeedbackField({ label: t("sessions.stepView.file.feedback"), placeholder: t("sessions.stepView.file.feedbackPlaceholder"), isPending: isBlocked(p), onSend: p.onFeedback });
  if (data === undefined) {
    if (file.error !== null)
      return (
        <div className={styles.part}>
          <ErrorMessage>{file.error}</ErrorMessage>
          <span>
            <Button size="sm" onClick={file.onRetry}>
              {t("sessions.stepView.file.retry")}
            </Button>
          </span>
        </div>
      );
    return <LoadingState>{t("sessions.stepView.file.loading")}</LoadingState>;
  }
  const planFile = step.files.find((f) => f.n === data.n);
  const value = p.edits ?? data.content;
  const marked = editedLinesOf(data.content, value);
  const { views, first } = fileViewsOf(data);
  // A new version opens on its own first view.
  const key = `${data.path}@${String(data.version)}`;
  const shownView = view !== null && view.key === key && views.includes(view.view) ? view.view : first;
  const original = shownView === "since" ? data.seen?.content : shownView === "changes" ? (data.base ?? undefined) : undefined;
  const next = step.files.filter((f) => f.n > data.n).sort((a, b) => a.n - b.n)[0];
  const viewLabel = (v: FileView) => {
    if (v === "whole") return t("sessions.stepView.view.whole");
    return t(`sessions.stepView.view.${v}`, lineChanges((v === "since" ? data.seen?.content : data.base) ?? "", value));
  };
  return (
    <div className={styles.file}>
      <div className={styles.fileHead}>
        {kindTag(data.kind)}
        <span className={`${styles.mono} ${styles.path}`}>{data.path}</span>
        {data.version > 1 && <span className={styles.version}>{t("sessions.stepView.file.version", { version: data.version })}</span>}
        <span className={styles.spacer} />
        {marked.length > 0 && (
          <Tag size="sm" color="var(--mark)">
            {tn("sessions.stepView.editedLines", marked.length)}
          </Tag>
        )}
      </div>
      {planFile?.line && <p className={styles.say}>{planFile.line}</p>}
      {views.length > 1 && <Segmented label={t("sessions.stepView.views")} value={shownView} onChange={(v) => setView({ key, view: v })} options={views.map((v) => ({ value: v, label: viewLabel(v) }))} />}
      <div className={styles.editor}>
        <CodeEditor
          key={`${key}:${shownView}`}
          path={data.path}
          value={value}
          original={original}
          settings={{ ...p.settings, diff: diff ?? p.settings.diff }}
          label={t("sessions.stepView.editorLabel", { path: data.path })}
          marked={marked}
          onChange={p.onEdit}
          diffBar={{
            tab: t(shownView === "since" ? "sessions.stepView.diffTab.since" : "sessions.stepView.diffTab.changes", { name: nameOf(data.path), before: data.seen?.version ?? 1, after: data.version }),
            label: t("sessions.stepView.diffLayout"),
            sideLabel: t("sessions.stepView.diffSide"),
            inlineLabel: t("sessions.stepView.diffInline"),
            onChange: setDiff,
          }}
        />
      </div>
      {feedback.field}
      <Actions
        isPhone={p.isPhone}
        block={p.block}
        primary={
          <Button key="validate" variant="primary" disabled={isBlocked(p)} onClick={p.onValidate}>
            {next === undefined ? t("sessions.stepView.file.validateLast") : t("sessions.stepView.file.validateNext", { n: next.n })}
          </Button>
        }
        others={[
          feedback.send,
          ...(p.edits !== null && p.edits !== data.content
            ? [
                <Button key="cancel" disabled={p.isPending} onClick={p.onCancelEdits}>
                  {t("sessions.stepView.file.cancel")}
                </Button>,
              ]
            : []),
        ]}
      />
    </div>
  );
}

// FR-226: while the session works: its plan in the writing, the file it writes, or the one it takes up again after the
// person's feedback, that feedback shown.
function WorkingView({ step, lastFeedback, current }: StepPanelProps & { current: StepPlanFile | undefined }) {
  if (step.step === "plan" || current === undefined) return <p className={styles.muted}>{t("sessions.stepView.planning")}</p>;
  // A file with a feedback, still current: the session rewrites it (FR-228's « reprend après ton retour »); the feedback
  // quoted when this browser sent it, else the line alone.
  if (current.feedbacks === 0) return <p className={styles.muted}>{t("sessions.stepView.writing", { n: current.n })}</p>;
  const feedback = lastFeedback !== null && (lastFeedback.n === null || lastFeedback.n === current.n) ? lastFeedback.text : null;
  return (
    <div className={styles.part}>
      <p className={styles.resumingLine}>
        <Tag size="sm" color="var(--working)">
          {t("sessions.stepView.resuming", { n: current.n })}
        </Tag>
        <span className={styles.mono}>{nameOf(current.path)}</span>
      </p>
      {feedback !== null && (
        <blockquote className={styles.feedback}>
          <b>{t("sessions.stepView.yourFeedback")}</b>
          <span>{feedback}</span>
        </blockquote>
      )}
      <p className={styles.muted}>{t("sessions.stepView.resumingHint")}</p>
    </div>
  );
}

// FR-227: the plan change the session asks before a file, its reason, the files added, removed or renamed, the new plan.
function ChangeView(p: StepPanelProps) {
  const change = p.step.change;
  const files = change?.files ?? p.step.files;
  return (
    <div className={styles.panel}>
      <h4 className={styles.title}>{change?.before != null ? t("sessions.stepView.change.title", { n: change.before }) : t("sessions.stepView.change.titleNoFile")}</h4>
      {change?.reason && <p>{change.reason}</p>}
      {change !== null && (change.added.length > 0 || change.removed.length > 0 || change.renamed.length > 0) && (
        <ul className={styles.changes}>
          {change.added.map((path) => (
            <li key={`+${path}`}>
              <Tag size="sm" color="var(--delta-add)">
                {t("sessions.stepView.change.added")}
              </Tag>
              <span className={styles.mono}>{path}</span>
            </li>
          ))}
          {change.removed.map((path) => (
            <li key={`-${path}`}>
              <Tag size="sm" color="var(--delta-remove)">
                {t("sessions.stepView.change.removed")}
              </Tag>
              <span className={styles.mono}>{path}</span>
            </li>
          ))}
          {change.renamed.map((r) => (
            <li key={`~${r.from}`}>
              <Tag size="sm" color="var(--delta-change)">
                {t("sessions.stepView.change.renamed")}
              </Tag>
              <span className={styles.mono}>
                {r.from} → {r.to}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className={styles.muted}>{tn("sessions.stepView.change.count", files.length)}</p>
      <PlanList files={files} reused={[]} added={change?.added ?? []} />
      <Actions
        isPhone={p.isPhone}
        block={p.block}
        primary={
          <Button key="accept" variant="primary" disabled={isBlocked(p)} onClick={() => p.onChange(true)}>
            {t("sessions.stepView.change.accept")}
          </Button>
        }
        others={[
          <Button key="refuse" disabled={isBlocked(p)} onClick={() => p.onChange(false)}>
            {t("sessions.stepView.change.refuse")}
          </Button>,
        ]}
      />
    </div>
  );
}

// FR-228: once every file is validated, « Vérification », what the person did on the way, and where the session is.
function DoneView({ step, verification }: StepPanelProps) {
  return (
    <div className={styles.panel}>
      <h4 className={styles.title}>{t("sessions.stepView.done.title")}</h4>
      <Progress files={step.files} isWaiting={false} />
      <p>{t("sessions.stepView.done.summary", endSummaryOf(step.files))}</p>
      {verification !== null && <p className={styles.working}>{verification}</p>}
      <p className={styles.muted}>{t("sessions.stepView.done.note")}</p>
    </div>
  );
}

// FR-227: « Finir sans moi » in the header while the session waits on its plan or a file, asked first.
export function StepFinishButton({ isPending, block, onFinish }: { isPending: boolean; block: string | null; onFinish(): void }) {
  const [isAsking, setAsking] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" disabled={isPending || block !== null} title={block ?? undefined} onClick={() => setAsking(true)}>
        {t("sessions.stepView.finish")}
      </Button>
      <ConfirmDialog
        isOpen={isAsking}
        title={t("sessions.stepView.finishTitle")}
        message={t("sessions.stepView.finishMessage")}
        confirmLabel={t("sessions.stepView.finish")}
        confirmVariant="primary"
        cancelLabel={t("sessions.stepView.finishCancel")}
        isPending={isPending}
        error={null}
        onConfirm={() => {
          setAsking(false);
          onFinish();
        }}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}
