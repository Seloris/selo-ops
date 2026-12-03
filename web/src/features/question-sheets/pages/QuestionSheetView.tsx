import { useState, type CSSProperties, type ReactNode } from "react";
import { dayTime } from "../../../shared/lib/dayTime.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { Grip } from "../../../shared/ui/Grip.tsx";
import { CheckIcon, HourglassIcon, RefreshIcon, SendIcon, SheetIcon, WarningIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import { ActionFailure } from "../../sessions/data/actionFailure.ts";
import type { Session } from "../../sessions/data/sessionView.ts";
import { useReplyQueue } from "../../sessions/data/useReplyQueue.ts";
import { StateLabel } from "../../sessions/ui/SessionBits.tsx";
import { titleText } from "../../sessions/ui/sessionText.ts";
import type { WaitAnswers } from "../../sessions/ui/WaitList.tsx";
import { useAskSheetMutation, useQuestionSheetQuery, useSheetActions } from "../data/useQuestionSheet.ts";
import { activeOf, columnsOf, discussTargetOf, MAIN, tabsOf, type DiscussionTab } from "../ui/discussionView.ts";
import { CloseDialog, SendDialog } from "../ui/SheetDialogs.tsx";
import { DiscussionTabs } from "../ui/SheetDiscussion.tsx";
import { SheetEmpty, SheetHead, SheetNote, SheetPhoneTabs } from "../ui/SheetFrame.tsx";
import { SheetPoints } from "../ui/SheetPoints.tsx";
import { barOf, firstOpenOf, isAllDone, isTreated, leftOf, picksOf, recapOf, sheetErrorText } from "../ui/sheetView.ts";
import { DiscussionPane, EMPTY_DRAFT, type Draft } from "./DiscussionPane.tsx";
import styles from "./QuestionSheetView.module.css";

// sessions-live FR-167, FR-175: the discussion column's width beside the points, the points' in full screen; never kept.
const DISCUSSION_W = { initial: 392, min: 300, max: 900 };
const POINTS_W = { initial: 468, min: 320, max: 900 };

const reasonOf = (error: Error) => (error instanceof ActionFailure ? sheetErrorText(error.code, error.message) : error.message || t("sessions.toast.failedUnknown"));

// sessions-live FR-167 to FR-170, FR-173, FR-174: a session's question sheet, in the place of its centre and its panel.
// `block`: why the session takes neither a reply nor a queued message (asking, sending and updating greyed with it);
// `isQueue`: it works in the background, a send waits for its turn's end; `isAgent`: an orchestrator or a dev agent.
// FR-171, FR-172, FR-175: its discussions beside the points, `wide` its full screen (the page hides its list), `isPhone`
// below 1024 px (tabs « Points » and « Discussion »).
export function QuestionSheetView({
  session,
  isAgent,
  block,
  isQueue,
  now,
  isPhone,
  wide,
  waitAnswersOf,
  onThread,
  onClose,
  onCopy,
  onFailed,
}: {
  session: Session;
  isAgent: boolean;
  block: string | null;
  isQueue: boolean;
  now: number;
  isPhone: boolean;
  wide: { isOn: boolean; onToggle: () => void };
  waitAnswersOf: (s: Session) => WaitAnswers;
  onThread: () => void;
  onClose: () => void;
  onCopy: (text: string) => void;
  onFailed: (title: string, hint: string) => void;
}) {
  const query = useQuestionSheetQuery(session.id);
  const ask = useAskSheetMutation();
  const actions = useSheetActions(session.id);
  const { answer, send, close, reopen, preview } = actions;
  const queue = useReplyQueue(session.id);
  // undefined until the person picks: the first « À traiter » (FR-170).
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const [dialog, setDialog] = useState<"send" | "close" | null>(null);
  // FR-172: the discussion tab picked, each discussion's field as typed (« Fiche »'s with its points), the phone's tab.
  const [tab, setTab] = useState<string>(MAIN);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [phoneTab, setPhoneTab] = useState<"points" | "discussion">("points");
  const [widths, setWidths] = useState({ discussion: DISCUSSION_W.initial, points: POINTS_W.initial });
  const sessionId = session.id;
  const title = titleText(session);
  const failed = (title: string) => (error: Error) => onFailed(title, reasonOf(error));
  const askAgain = (isWithSubSessions: boolean) => ask.mutate({ sessionId, isWithSubSessions }, { onError: failed(t("questionSheets.toast.askFailed")) });
  const isWide = wide.isOn && !isPhone;

  const head = (progress: Parameters<typeof SheetHead>[0]["progress"], main: ReactNode, menu: Parameters<typeof SheetHead>[0]["menu"], hasWide = false) => (
    <SheetHead
      title={title}
      state={<StateLabel session={session} />}
      progress={progress}
      main={main}
      menu={menu}
      wide={hasWide && !isPhone ? wide : null}
      onThread={onThread}
      onClose={onClose}
    />
  );
  const noMenu = { onCopy: null, update: null, onClose: null };
  const frame = (content: ReactNode, top = head(null, null, noMenu)) => (
    <div className={styles.sheet}>
      <div className={styles.column}>
        {top}
        {content}
      </div>
    </div>
  );

  if (query.isPending) return frame(<LoadingState>{t("questionSheets.page.loading")}</LoadingState>);
  if (query.isError)
    return frame(
      <div className={styles.list}>
        <ErrorMessage>{t("questionSheets.page.error", { message: query.error.message })}</ErrorMessage>
        <span>
          <Button size="sm" onClick={() => void query.refetch()}>
            {t("questionSheets.page.retry")}
          </Button>
        </span>
      </div>,
    );
  const sheet = query.data;
  if (sheet === null)
    return frame(
      <SheetEmpty
        icon={<SheetIcon />}
        title={t("questionSheets.entry.ask")}
        text={t("questionSheets.page.none")}
        actions={
          <Button variant="primary" disabled={block !== null || ask.isPending} title={block ?? undefined} onClick={() => askAgain(false)}>
            <SheetIcon />
            {t("questionSheets.entry.ask")}
          </Button>
        }
      />,
    );

  // sessions-live FR-169: asked, queued or under way, or a first reply unreadable.
  if (sheet.state === "requested" || sheet.state === "unreadable") {
    const queueItemId = sheet.request?.queueItemId ?? null;
    if (sheet.state === "requested" && queueItemId !== null)
      return frame(
        <SheetEmpty
          icon={<HourglassIcon />}
          title={t("questionSheets.request.queued")}
          text={t("questionSheets.request.queuedHint")}
          actions={
            <>
              <Button disabled={queue.sendNow.isPending} onClick={() => queue.sendNow.mutate(undefined, { onError: failed(t("questionSheets.toast.failed")) })}>
                <SendIcon />
                {t("questionSheets.request.sendNow")}
              </Button>
              <Button variant="ghost" disabled={queue.cancel.isPending} onClick={() => queue.cancel.mutate(queueItemId, { onError: failed(t("questionSheets.toast.failed")) })}>
                {t("questionSheets.request.cancel")}
              </Button>
            </>
          }
        />,
      );
    if (sheet.state === "requested")
      return frame(
        <SheetEmpty
          icon={<StatusDot tone="pulse" />}
          title={t("questionSheets.request.preparing")}
          text={t("questionSheets.request.preparingHint")}
        />,
      );
    return frame(
      <SheetEmpty
        icon={<WarningIcon />}
        title={t("questionSheets.unreadable.title")}
        text={`${sheet.unreadable?.reason ?? ""} ${t("questionSheets.unreadable.kept")}`}
        actions={
          <Button variant="primary" disabled={block !== null || ask.isPending} title={block ?? undefined} onClick={() => askAgain(sheet.isWithSubSessions)}>
            <RefreshIcon />
            {t("questionSheets.unreadable.ask")}
          </Button>
        }
        // `question-sheet` BR-04: the raw text as text only.
        raw={sheet.unreadable?.raw}
      />,
    );
  }

  const isClosed = sheet.state === "closed";
  const openNumber = open === undefined ? firstOpenOf(sheet.points) : open;
  const left = leftOf(sheet);
  const sendCount = picksOf(sheet.points).now.length;
  const sendLabel = t(isAgent ? "questionSheets.send.buttonAgent" : "questionSheets.send.button");
  const update = { reason: block ?? (sheet.request !== null ? t("questionSheets.error.requestPending") : null), onSelect: () => askAgain(sheet.isWithSubSessions) };
  const closeNow = (isSending: boolean) =>
    close.mutate(
      { sessionId, isSending },
      {
        onSuccess: () => setDialog(null),
        onError: (error) => {
          if (dialog === null) failed(t("questionSheets.toast.failed"))(error);
        },
      },
    );
  // FR-174: nothing left, the sheet closes at once.
  const askClose = () => (left.unsent === 0 && left.open === 0 && left.discussions === 0 ? closeNow(false) : setDialog("close"));
  const main = isClosed ? null : isAllDone(sheet) ? (
    <Button variant="primary" disabled={close.isPending} onClick={askClose}>
      <CheckIcon />
      {t("questionSheets.main.close")}
    </Button>
  ) : (
    <Button variant="primary" disabled={sheet.treatedCount === 0 || block !== null || answer.isPending} title={block ?? undefined} onClick={() => setDialog("send")}>
      <SendIcon />
      {sendCount > 0 ? t("questionSheets.send.count", { label: sendLabel, count: sendCount }) : sendLabel}
    </Button>
  );
  const menu = { onCopy: () => onCopy(recapOf(sheet, title)), update, onClose: isClosed ? null : askClose };
  const progress = { validated: sheet.validatedDecisionCount, decisions: sheet.decisionCount, treated: sheet.treatedCount, points: sheet.pointCount, bar: barOf(sheet.points) };
  const onAnswer = (number: string, body: { text?: string; isAgreed?: boolean }) =>
    answer.mutateAsync({ sessionId, number, ...body }).then(
      (next) => {
        // FR-170: a point treated moves to « Traités » and the next « À traiter » opens, unless another was picked meanwhile.
        const point = next.points.find((p) => p.number === number);
        if (point !== undefined && isTreated(point)) setOpen((current) => (current === undefined || current === number ? firstOpenOf(next.points, number) : current));
      },
      (error: Error) => {
        throw new Error(reasonOf(error));
      },
    );
  const time = (iso: string) => dayTime(iso, now).time;
  // `question-sheet` BR-15: an archived session's sheet is read and edited, never discussed.
  const discussBlock = session.isArchived ? t("questionSheets.error.archived") : null;
  const draftOf = (key: string) => drafts[key] ?? EMPTY_DRAFT;
  const setDraft = (key: string, draft: Draft) => setDrafts((all) => ({ ...all, [key]: draft }));
  // FR-171: « Discuter » puts the point in « Fiche »'s field, or shows the discussion apart that holds it.
  const onDiscuss = (number: string) => {
    const target = discussTargetOf(sheet, number);
    if (target === MAIN) {
      const draft = draftOf(MAIN);
      if (!draft.numbers.includes(number)) setDraft(MAIN, { ...draft, numbers: [...draft.numbers, number] });
    }
    // In full screen « Fiche » always shows: the other column keeps its tab.
    if (!(isWide && target === MAIN)) setTab(target);
    setPhoneTab("discussion");
  };
  const tabs = tabsOf(sheet);
  const discussionColumn = (column: DiscussionTab[]) => {
    const active = activeOf(column, tab);
    return (
      <div key={column[0]?.key ?? MAIN} className={styles.column}>
        {column.length > 1 && active !== undefined && <DiscussionTabs tabs={column} active={active.key} onPick={setTab} />}
        {active !== undefined && (
          <DiscussionPane
            key={active.key}
            sheet={sheet}
            tab={active}
            now={now}
            draft={draftOf(active.key)}
            block={discussBlock}
            actions={actions}
            waitAnswersOf={waitAnswersOf}
            reasonOf={reasonOf}
            onDraft={(draft) => setDraft(active.key, draft)}
            onOpened={setTab}
            onFailed={onFailed}
          />
        )}
      </div>
    );
  };

  const list = (
    <div className={styles.list}>
      {isClosed && sheet.closedAt !== null && (
        <SheetNote
          icon={<CheckIcon />}
          actions={
            <>
              <Button size="sm" onClick={menu.onCopy}>
                {t("questionSheets.menu.copy")}
              </Button>
              <Button size="sm" disabled={reopen.isPending} onClick={() => reopen.mutate({ sessionId }, { onError: failed(t("questionSheets.toast.failed")) })}>
                <RefreshIcon />
                {t("questionSheets.closed.reopen")}
              </Button>
            </>
          }
        >
          <b>{t("questionSheets.closed.at", { day: dayTime(sheet.closedAt, now).day, time: time(sheet.closedAt) })}</b>
        </SheetNote>
      )}
      {sheet.unreadable !== null && sheet.preparedAt !== null && (
        <SheetNote
          tone="warn"
          icon={<WarningIcon />}
          actions={
            <Button size="sm" variant="ghost" disabled={update.reason !== null || ask.isPending} title={update.reason ?? undefined} onClick={update.onSelect}>
              {t("questionSheets.unreadable.askAgain")}
            </Button>
          }
        >
          <b>{t("questionSheets.unreadable.update")}</b> {t("questionSheets.unreadable.updateKept", { time: time(sheet.preparedAt) })}
        </SheetNote>
      )}
      {!isClosed && sheet.lastSend !== null && (
        <SheetNote icon={<SendIcon />}>
          {tn("questionSheets.lastSend", sheet.lastSend.count, { time: time(sheet.lastSend.at) })} {tn("questionSheets.lastSendOpen", sheet.lastSend.openCount)}
        </SheetNote>
      )}
      <SheetPoints sheet={sheet} openNumber={openNumber} now={now} onOpen={setOpen} onAnswer={onAnswer} discuss={{ block: discussBlock, onDiscuss }} />
      {dialog === "send" && (
        <SendDialog
          title={sendLabel}
          points={sheet.points}
          now={now}
          isQueue={isQueue}
          isPending={send.isPending}
          error={send.isError ? reasonOf(send.error) : null}
          preview={{ text: preview.data?.message ?? null, isPending: preview.isPending, error: preview.isError ? reasonOf(preview.error) : null }}
          onPreview={(numbers) => preview.mutate(numbers)}
          onSend={(numbers) => send.mutate({ sessionId, numbers }, { onSuccess: () => setDialog(null) })}
          onClose={() => {
            send.reset();
            preview.reset();
            setDialog(null);
          }}
        />
      )}
      {dialog === "close" && (
        <CloseDialog
          left={left}
          sendBlock={block}
          isPending={close.isPending}
          error={close.isError ? reasonOf(close.error) : null}
          onClose={closeNow}
          onCancel={() => {
            close.reset();
            setDialog(null);
          }}
        />
      )}
    </div>
  );

  // FR-175: below 1024 px the sheet covers the screen, on tabs « Points » and « Discussion », the main button held at
  // the bottom of « Points ».
  if (isPhone)
    return (
      <div className={styles.sheet}>
        <div className={styles.column}>
          {head(progress, null, menu)}
          <SheetPhoneTabs tab={phoneTab} treated={sheet.treatedCount} points={sheet.pointCount} onPick={setPhoneTab} />
          {phoneTab === "points" ? (
            <>
              {list}
              {main !== null && <div className={styles.foot}>{main}</div>}
            </>
          ) : (
            discussionColumn(tabs)
          )}
        </div>
      </div>
    );

  // FR-167: the points and the discussion side by side, each scrolling alone, FR-27's grip between them: it sizes the
  // discussion, or the points in full screen, where the discussions share the width left (FR-175).
  const sized = isWide ? { key: "points" as const, bounds: POINTS_W, side: "before" as const } : { key: "discussion" as const, bounds: DISCUSSION_W, side: "after" as const };
  const resize = (width: number) => setWidths((all) => ({ ...all, [sized.key]: Math.min(sized.bounds.max, Math.max(sized.bounds.min, Math.round(width))) }));
  return (
    <div
      className={`${styles.sheet} ${styles.split} ${isWide ? styles.wide : ""}`}
      style={{ "--discussion-w": `${widths.discussion}px`, "--points-w": `${widths.points}px` } as CSSProperties}
    >
      <div className={styles.column}>
        {head(progress, main, menu, true)}
        {list}
      </div>
      <Grip
        label={t(isWide ? "questionSheets.grip.points" : "questionSheets.grip.discussion")}
        width={widths[sized.key]}
        min={sized.bounds.min}
        max={sized.bounds.max}
        step={24}
        side={sized.side}
        onResize={resize}
        onResizeEnd={resize}
        onReset={() => resize(sized.bounds.initial)}
      />
      <div className={styles.discussions}>{columnsOf(tabs, isWide).map(discussionColumn)}</div>
    </div>
  );
}
