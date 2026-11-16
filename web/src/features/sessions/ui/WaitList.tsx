import { t } from "../../../shared/lib/i18n/index.ts";
import type { SessionWait } from "../data/sessionView.ts";
import type { WaitAnswerBody } from "../data/useAnswerWaitMutation.ts";
import { WaitAnswerForm } from "./WaitAnswerForm.tsx";
import { WaitView } from "./WaitView.tsx";
import { timeLeft } from "./waits.ts";
import styles from "./WaitList.module.css";

// sessions-live FR-75: the answers of the page, one at a time; what became of each wait answered here, by its stamp.
export interface WaitAnswers {
  pendingStamp: string | null;
  isBusy: boolean;
  errorOf: (stamp: string) => string | null;
  outcomeOf: (stamp: string) => "sent" | "resolved" | null;
  onSend: (stamp: string, body: WaitAnswerBody) => void;
}

// sessions-live FR-73 to FR-75: the session's waits in the detail, oldest first; one « en attente » takes its answer,
// « Réponse envoyée » or « Déjà résolue » in place of its controls once it is sent or refused, until it goes.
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
                {outcome && <p className={outcome === "sent" ? styles.sent : styles.resolved}>{t(outcome === "sent" ? "sessions.wait.sent" : "sessions.wait.resolved")}</p>}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
