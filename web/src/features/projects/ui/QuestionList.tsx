import { useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import type { DevLaunch } from "../../workbench/ui/devLaunch.ts";
import { DevLaunchButton } from "../../workbench/ui/DevLaunchButton.tsx";
import type { Question } from "../data/useQuestions.ts";
import { Markdown } from "./Markdown.tsx";
import { ProposalList, type ProposalActions } from "./ProposalList.tsx";
import { answerMeta, failureText, questionTitle, stateText, tokensText } from "./questions.ts";
import styles from "./Questions.module.css";

// projects FR-21: an answer's total tokens, each kind's count on hover.
function Tokens({ question }: { question: Question }) {
  const text = tokensText(question);
  if (text === null) return null;
  return (
    <span className={styles.mono} title={text.hint}>
      <span aria-hidden="true">{text.label}</span>
      <span className={styles.srOnly}>{text.hint}</span>
    </span>
  );
}

// sessions-live FR-231: « Lancer un dev » on a whole research, in the research panel alone.
export interface DevelopActions {
  // The question being sent; its button waits for it.
  developing: string | null;
  onDevelop: (question: Question, launch: DevLaunch | undefined) => void;
}

// projects FR-21: newest first, each with its text, its age and its state, its proposals under a « Répondu »
// (sessions-live FR-131); « Supprimer » after a confirmation.
export function QuestionList({
  questions,
  now,
  age,
  isDeleting,
  deleteError,
  onDelete,
  proposals,
  develop,
  isPathShown = false,
}: {
  questions: Question[];
  // sessions-live FR-131: a « Répondu » question's proposals, settled from the list.
  proposals: ProposalActions;
  develop?: DevelopActions;
  // sessions-live FR-130: every question of the project, each naming its file.
  isPathShown?: boolean;
  now: number;
  age: (ms: number) => string;
  isDeleting: boolean;
  deleteError: string | null;
  // Resolves true once deleted: the confirmation closes; false keeps it open with its error.
  onDelete: (id: string) => Promise<boolean>;
}) {
  const [confirming, setConfirming] = useState<Question | null>(null);
  if (questions.length === 0) return <EmptyState>{t("projects.questions.empty")}</EmptyState>;
  return (
    <>
      <ul className={styles.list} aria-label={t("projects.questions.list")}>
        {questions.map((q) => (
          <li key={q.id} className={styles.item}>
            <div className={styles.itemHead}>
              <span className={`${styles.itemTitle} ${q.preset !== null ? styles.preset : ""}`}>{questionTitle(q)}</span>
              <Button size="sm" variant="ghost" onClick={() => setConfirming(q)}>
                {t("projects.questions.delete")}
              </Button>
            </div>
            <div className={styles.itemMeta}>
              <span className={`${styles.state} ${styles[q.state]}`}>
                {q.state === "running" && <StatusDot tone="pulse" />}
                {stateText(q, now, age)}
              </span>
              <span>{t("projects.questions.age", { age: age(now - Date.parse(q.askedAt)) })}</span>
              {isPathShown && q.path !== null && <span className={styles.mono}>{q.path}</span>}
              {q.state === "answered" && <span className={styles.mono}>{answerMeta(q, age)}</span>}
              {q.state === "answered" && <Tokens question={q} />}
            </div>
            {q.state === "answered" && (
              <div className={styles.answer}>
                <Markdown source={q.answer ?? ""} />
              </div>
            )}
            {q.state === "answered" &&
              develop &&
              (q.developedAt !== null ? (
                <p className={styles.developed}>{t("projects.questions.developed", { project: proposals.project, age: age(now - Date.parse(q.developedAt)) })}</p>
              ) : (
                <div className={styles.develop}>
                  <DevLaunchButton
                    label={t("projects.questions.develop")}
                    variant="primary"
                    align="start"
                    disabled={develop.developing === q.id}
                    defaults={proposals.launchDefaults}
                    summary={t("workbench.devLaunch.toDev", { project: proposals.project, subject: questionTitle(q) })}
                    onLaunch={(launch) => develop.onDevelop(q, launch)}
                  />
                </div>
              ))}
            {q.state === "answered" && <ProposalList question={q} actions={proposals} now={now} age={age} />}
            {q.state === "failed" && <p className={styles.failure}>{failureText(q)}</p>}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        isOpen={confirming !== null}
        title={t("projects.questions.deleteTitle")}
        message={t("projects.questions.deleteMessage")}
        confirmLabel={t("projects.questions.delete")}
        cancelLabel={t("projects.questions.deleteCancel")}
        isPending={isDeleting}
        error={deleteError}
        onConfirm={() => {
          if (confirming === null) return;
          void onDelete(confirming.id).then((isDeleted) => {
            if (isDeleted) setConfirming(null);
          });
        }}
        onCancel={() => setConfirming(null)}
      >
        {confirming && <p className={styles.confirmText}>{questionTitle(confirming)}</p>}
      </ConfirmDialog>
    </>
  );
}
