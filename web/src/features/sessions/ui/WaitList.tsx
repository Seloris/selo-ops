import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import type { SessionWait } from "../data/sessionView.ts";
import type { WaitAnswerBody } from "../data/useAnswerWaitMutation.ts";
import { WaitAnswerForm } from "./WaitAnswerForm.tsx";
import { WaitView } from "./WaitView.tsx";
import { timeLeft, type WaitOutcome } from "./waits.ts";
import styles from "./WaitList.module.css";

// sessions-live FR-75: the answers of the page, one at a time; what became of each wait answered here, by its stamp.
export interface WaitAnswers {
  pendingStamp: string | null;
  isBusy: boolean;
  errorOf: (stamp: string) => string | null;
  outcomeOf: (stamp: string) => WaitOutcome | null;
  onSend: (stamp: string, body: WaitAnswerBody) => void;
  // sessions-live FR-153: « J'ai lu » on a question, the stamp on its way while it is sent.
  readingStamp: string | null;
  onRead: (stamp: string) => void;
  // sessions-live FR-154: « J'ai lu » on a research's proposals waiting, shown by the detail under « Propositions à valider ».
  isReadingProposals: boolean;
  onReadProposals: () => void;
  // sessions-live FR-153: « J'ai lu » on a question asked in the text alone (no wait), shown by the detail under it.
  isReadingQuestion: boolean;
  onReadQuestion: () => void;
}

const OUTCOME_TEXT = { sent: "sessions.wait.sent", released: "sessions.wait.released", resolved: "sessions.wait.resolved" } as const;

// sessions-live FR-73 to FR-75: the session's waits in the detail, oldest first; one « en attente » takes its answer,
// « Réponse envoyée », « Relâchée » or « Déjà résolue » in place of its controls once it is sent, released or refused,
// until it goes; FR-153: a question not marked read yet offers « J'ai lu ».
export function WaitList({ waits, now, answers }: { waits: readonly SessionWait[]; now: number; answers: WaitAnswers }) {
  return (
    <div className={styles.list}>
      {waits.map((wait) => {
        const outcome = answers.outcomeOf(wait.stamp);
        const isOpen = timeLeft(wait, now) !== null;
        return (
          <div key={wait.stamp} className={styles.item}>
            {isOpen && outcome === null ? (
              <WaitAnswerForm
                wait={wait}
                now={now}
                isPending={answers.pendingStamp === wait.stamp}
                isDisabled={answers.isBusy}
                error={answers.errorOf(wait.stamp)}
                onSend={(body) => answers.onSend(wait.stamp, body)}
              />
            ) : (
              <>
                <WaitView wait={wait} now={now} />
                {outcome && <p className={outcome === "resolved" ? styles.resolved : styles.sent}>{t(OUTCOME_TEXT[outcome])}</p>}
              </>
            )}
            {wait.kind === "question" && !wait.isRead && outcome === null && (
              <div className={styles.read}>
                <Button size="sm" variant="quiet" title={t("sessions.wait.readHint")} disabled={answers.readingStamp !== null} onClick={() => answers.onRead(wait.stamp)}>
                  {t("sessions.wait.read")}
                </Button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
