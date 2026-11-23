import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import type { DevLaunch, DevLaunchDefaults } from "../../workbench/ui/devLaunch.ts";
import { DevLaunchButton } from "../../workbench/ui/DevLaunchButton.tsx";
import type { Question } from "../data/useQuestions.ts";
import { acceptLabel, proposalKindLabel, settledText, settlingKey } from "./questions.ts";
import styles from "./Questions.module.css";

// sessions-live FR-131: what the page does with a « Répondu » question's proposals.
export interface ProposalActions {
  // The project's name, for « {projet}/dev ».
  project: string;
  // The proposal being settled, `{question id}:{index}`; its buttons wait for it.
  settling: string | null;
  // `workbench` FR-53: the presets of a « Développement »'s « Oui » menu.
  launchDefaults: DevLaunchDefaults | undefined;
  // `launch`: a « Oui » on a « Développement » with the person's choices (`dev-agent` BR-12).
  onSettle: (question: Question, index: number, isAccepted: boolean, launch?: DevLaunch) => void;
}

// sessions-live FR-131: under a « Répondu » question, its proposals waiting for a « Oui » or a « Non », the settled ones on
// one line; « Rien à proposer » when it has none.
export function ProposalList({ question, actions, now, age }: { question: Question; actions: ProposalActions; now: number; age: (ms: number) => string }) {
  if (question.proposals.length === 0) return <p className={styles.noProposal}>{t("projects.proposals.none")}</p>;
  return (
    <div className={styles.proposals}>
      <p className={styles.proposalsTitle}>{t("projects.proposals.title")}</p>
      <ul className={styles.proposalList}>
        {question.proposals.map((p, i) => {
          if (p.status !== "waiting") {
            return (
              <li key={i} className={`${styles.proposal} ${styles.settled}`}>
                <Tag size="sm">{proposalKindLabel(p.kind)}</Tag>
                <span className={styles.proposalTitle}>{p.title}</span>
                <span className={styles.settledText}>{settledText(p, actions.project, now, age)}</span>
              </li>
            );
          }
          const isBusy = actions.settling === settlingKey(question.id, i);
          return (
            <li key={i} className={styles.proposal}>
              <div className={styles.proposalHead}>
                <Tag size="sm">{proposalKindLabel(p.kind)}</Tag>
                <span className={styles.proposalTitle}>{p.title}</span>
              </div>
              <p className={styles.proposalText}>{p.text}</p>
              <div className={styles.proposalButtons}>
                {p.kind === "development" ? (
                  <DevLaunchButton
                    label={acceptLabel(p.kind, actions.project)}
                    variant="primary"
                    align="start"
                    disabled={isBusy}
                    defaults={actions.launchDefaults}
                    summary={t("workbench.devLaunch.toDev", { project: actions.project, subject: p.title })}
                    onLaunch={(launch) => actions.onSettle(question, i, true, launch)}
                  />
                ) : (
                  <Button size="sm" variant="primary" disabled={isBusy} onClick={() => actions.onSettle(question, i, true)}>
                    {acceptLabel(p.kind, actions.project)}
                  </Button>
                )}
                <Button size="sm" variant="quiet" disabled={isBusy} onClick={() => actions.onSettle(question, i, false)}>
                  {t("projects.proposals.reject")}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
