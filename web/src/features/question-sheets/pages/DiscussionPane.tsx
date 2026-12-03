import { useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import type { Session } from "../../sessions/data/sessionView.ts";
import { useReplyQueue } from "../../sessions/data/useReplyQueue.ts";
import { useSessionQuery } from "../../sessions/data/useSessionQuery.ts";
import { ConversationThread } from "../../sessions/ui/ConversationThread.tsx";
import { WaitList, type WaitAnswers } from "../../sessions/ui/WaitList.tsx";
import { useIsSmall } from "../../sessions/ui/SessionDetail.tsx";
import { useDiscussionThreadQuery, type useSheetActions } from "../data/useQuestionSheet.ts";
import { addableOf, conclusionsAt, MAIN, shownMessagesOf, titleOf, type DiscussionTab } from "../ui/discussionView.ts";
import { Conclusions, DiscussionEmpty, DiscussionField, DiscussionHead, NumberTags, UnreadableNote } from "../ui/SheetDiscussion.tsx";
import type { QuestionSheet } from "../ui/sheetView.ts";
import styles from "./DiscussionPane.module.css";

export interface Draft {
  text: string;
  numbers: string[];
}

export const EMPTY_DRAFT: Draft = { text: "", numbers: [] };

// sessions-live FR-171, FR-172: one discussion of the sheet: its head, its thread with its conclusions and its waits
// (FR-73, FR-75), the messages queued for it (FR-151), and its field while the sheet is open.
export function DiscussionPane({
  sheet,
  tab,
  now,
  draft,
  block,
  actions,
  waitAnswersOf,
  reasonOf,
  onDraft,
  onOpened,
  onFailed,
}: {
  sheet: QuestionSheet;
  tab: DiscussionTab;
  now: number;
  draft: Draft;
  // `question-sheet` BR-15: why nothing is sent (the sheet's session archived).
  block: string | null;
  actions: Pick<ReturnType<typeof useSheetActions>, "discuss" | "closeDiscussion" | "settle">;
  waitAnswersOf: (s: Session) => WaitAnswers;
  reasonOf: (error: Error) => string;
  onDraft: (draft: Draft) => void;
  // « Ouvrir à part »: the discussion it opened.
  onOpened: (discussionId: string) => void;
  onFailed: (title: string, hint: string) => void;
}) {
  const { discuss, closeDiscussion, settle } = actions;
  const sessionId = sheet.sessionId;
  const d = tab.discussion;
  const isMain = tab.key === MAIN;
  const isClosed = sheet.state === "closed";
  const isLive = d !== undefined && d.state !== "ended";
  const [error, setError] = useState<string | null>(null);
  const thread = useDiscussionThreadQuery(sessionId, d?.id ?? "");
  const isSmall = useIsSmall();
  // Its own session, in no list: read by its id for its waits.
  const own = useSessionQuery(isLive ? d.sessionId : "");
  const queued = d?.pendingMessages.filter((m) => m.isQueued) ?? [];
  const queue = useReplyQueue(queued.length > 0 && d !== undefined ? d.sessionId : "");
  const failed = (title: string) => (e: Error) => onFailed(title, reasonOf(e));

  const shown = shownMessagesOf(thread.messages);
  const byOffset = new Map(shown.map((m) => [m.offset, m]));
  const conclusions = conclusionsAt(shown, d?.conclusions ?? []);
  const extras = {
    head: (offset: number) => <NumberTags numbers={byOffset.get(offset)?.numbers ?? []} />,
    below: (offset: number) => {
      const reason = byOffset.get(offset)?.unreadable ?? null;
      const list = conclusions.get(offset);
      return (
        <>
          {reason !== null && <UnreadableNote reason={reason} />}
          {list !== undefined && d !== undefined && (
            <Conclusions
              conclusions={list}
              points={sheet.points}
              isReadOnly={isClosed}
              isPending={settle.isPending}
              onSettle={(c, action) => settle.mutate({ sessionId, discussionId: d.id, conclusionId: c.id, action }, { onError: failed(t("questionSheets.toast.failed")) })}
            />
          )}
        </>
      );
    },
  };

  const send = (target: string) => {
    const before = new Set(sheet.discussions.map((x) => x.id));
    discuss.mutate(
      { sessionId, discussion: target, text: draft.text.trim(), numbers: isMain ? draft.numbers : [] },
      {
        onSuccess: (next) => {
          setError(null);
          onDraft(EMPTY_DRAFT);
          const opened = next.discussions.find((x) => !x.isMain && !before.has(x.id));
          if (target === "new" && opened !== undefined) onOpened(opened.id);
        },
        onError: (e) => setError(reasonOf(e)),
      },
    );
  };
  const waits = own.data?.waits ?? [];

  return (
    <div className={styles.pane}>
      <DiscussionHead
        title={titleOf(tab, sheet.points)}
        hint={t(isClosed ? "questionSheets.discussion.endedHint" : isMain ? "questionSheets.discussion.mainHint" : "questionSheets.discussion.apartHint")}
        state={d?.state ?? null}
        onClose={!isMain && !isClosed && isLive ? () => closeDiscussion.mutate({ sessionId, discussionId: d.id }, { onError: failed(t("questionSheets.toast.failed")) }) : null}
      />
      {d === undefined ? (
        <DiscussionEmpty isClosed={isClosed} />
      ) : isLive && !thread.isAvailable && thread.error === null && queued.length === 0 ? (
        // A discussion just started is not in the export yet: its transcript is not missing, it is coming.
        <p className={styles.starting}>{t("questionSheets.discussion.starting")}</p>
      ) : (
        <div className={styles.thread}>
        <ConversationThread
          thread={{ ...thread, messages: shown }}
          now={now}
          extras={extras}
          queued={
            queued.length === 0
              ? undefined
              : {
                  items: queued.map((m) => ({ id: m.id, prompt: m.text, attachments: [] })),
                  cancellingId: queue.cancel.isPending ? queue.cancel.variables : null,
                  isError: false,
                  onCancel: (id) => queue.cancel.mutate(id, { onError: failed(t("questionSheets.toast.failed")) }),
                  isSending: queue.sendNow.isPending,
                  onSendNow: () => queue.sendNow.mutate(undefined, { onError: failed(t("questionSheets.toast.failed")) }),
                }
          }
        />
        </div>
      )}
      {own.data !== undefined && waits.length > 0 && (
        <div className={styles.waits}>
          <WaitList waits={waits} now={now} answers={waitAnswersOf(own.data)} isPhone={isSmall} />
        </div>
      )}
      {!isClosed && (isMain || isLive) && (
        <DiscussionField
          placeholder={t(isMain ? "questionSheets.discussion.placeholderMain" : "questionSheets.discussion.placeholderApart")}
          text={draft.text}
          numbers={isMain ? draft.numbers : null}
          addable={isMain ? addableOf(sheet, draft.numbers) : []}
          isQueue={d?.state === "answering"}
          isPending={discuss.isPending}
          block={block}
          error={error}
          onText={(text) => {
            setError(null);
            onDraft({ ...draft, text });
          }}
          onNumbers={(numbers) => onDraft({ ...draft, numbers })}
          onSend={() => send(isMain ? MAIN : tab.key)}
          onOpenApart={() => send("new")}
        />
      )}
    </div>
  );
}
