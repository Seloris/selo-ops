import type { ReactNode } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import type { SessionWait } from "../data/sessionView.ts";
import type { WaitAnswerBody } from "../data/useAnswerWaitMutation.ts";
import { WaitAnswerForm } from "./WaitAnswerForm.tsx";
import { WaitView } from "./WaitView.tsx";
import { answersByWaitOf, isOpenWait, mergedWaitOf, waitGroupsOf, type AnswerDraft, type WaitOutcome } from "./waits.ts";
import styles from "./WaitList.module.css";

// sessions-live FR-75: the answers of the page, one at a time; what became of each wait answered here, by its stamp.
export interface WaitAnswers {
  pendingStamp: string | null;
  isBusy: boolean;
  errorOf: (stamp: string) => string | null;
  outcomeOf: (stamp: string) => WaitOutcome | null;
  // Sent in order, each to its own wait, stopping at the first failure; `onSent` once all went.
  onSend: (sends: readonly { stamp: string; body: WaitAnswerBody }[], onSent?: () => void) => void;
  // sessions-live FR-153: « J'ai lu » on what the session asks, shown once by the detail (AttentionRead).
  isReadingAttention: boolean;
  onReadAttention: () => void;
}

const OUTCOME_TEXT = { sent: "sessions.wait.sent", released: "sessions.wait.released", resolved: "sessions.wait.resolved" } as const;

// sessions-live FR-73 to FR-75: the session's waits in the detail, oldest first, the question waits « en attente » of one
// asker as one set (waitGroupsOf); one « en attente » takes its answer, « Réponse envoyée », « Relâchée » or « Déjà
// résolue » in place of its controls once every wait of its set is sent, released or refused, until it goes. Alone, its
// parts share the dock's height and the dock's band names a permission's tool (FR-19); `end`: what scrolls with its
// options on a phone; `onDraft`: an open question set's options picked and texts typed (FR-177).
export function WaitList({
  waits,
  now,
  answers,
  isPhone,
  end,
  onDraft,
}: {
  waits: readonly SessionWait[];
  now: number;
  answers: WaitAnswers;
  isPhone: boolean;
  end?: ReactNode;
  onDraft?: (draft: AnswerDraft) => void;
}) {
  const groups = waitGroupsOf(waits, now);
  const isAlone = groups.length === 1;
  return (
    <div className={styles.list}>
      {groups.map((group) => {
        const wait = mergedWaitOf(group);
        const outcomes = group.map((w) => answers.outcomeOf(w.stamp));
        const outcome = outcomes.includes(null) ? null : (outcomes.find((o) => o === "resolved") ?? outcomes[0] ?? null);
        // A set partly sent sends only the waits still without an answer.
        const unsent = group.filter((_, i) => outcomes[i] === null);
        const isOpen = isOpenWait(wait, now);
        // An open set keeps its key, and so its answers, while its first wait goes before the next (sent, or past its deadline).
        const key = isOpen && wait.kind === "question" ? `questions:${wait.agentId ?? ""}` : wait.stamp;
        return (
          <div key={key} className={styles.item}>
            {isOpen && outcome === null ? (
              <WaitAnswerForm
                wait={wait}
                now={now}
                isAlone={isAlone}
                isPhone={isPhone}
                end={end}
                isPending={group.some((w) => answers.pendingStamp === w.stamp)}
                isDisabled={answers.isBusy}
                error={group.map((w) => answers.errorOf(w.stamp)).find((e) => e !== null) ?? null}
                onSend={(body) => answers.onSend(answersByWaitOf(unsent, body))}
                // Only a set alone feeds « Répondre » (FR-177): the one left after another went reports its draft again.
                onDraft={isAlone ? onDraft : undefined}
              />
            ) : (
              <>
                <WaitView wait={wait} now={now} isToolNamed={!isAlone} />
                {outcome && <p className={outcome === "resolved" ? styles.resolved : styles.sent}>{t(OUTCOME_TEXT[outcome])}</p>}
                {end}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
