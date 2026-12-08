import { useState, type ReactNode } from "react";
import { dayTime } from "../../../shared/lib/dayTime.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import { ChatIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, PenIcon, QuestionMarkIcon, RefreshIcon, ReplyIcon, ScaleIcon } from "../../../shared/ui/icons.tsx";
import { MessageMarkdown } from "../../sessions/ui/MessageMarkdown.tsx";
import { answerText, discussionStateOf, groupsOf, isTreated, statusText, unsavedText, type PointGroup, type QuestionSheet, type SheetPoint } from "./sheetView.ts";
import styles from "./SheetPoints.module.css";

// `question-sheet` BR-06.
const SHEET_TEXT_MAX = 2000;

type Answer = { text?: string; isAgreed?: boolean };

const GROUP_TITLES: Record<PointGroup, "questionSheets.group.open" | "questionSheets.group.discussed" | "questionSheets.group.treated"> = {
  open: "questionSheets.group.open",
  discussed: "questionSheets.group.discussed",
  treated: "questionSheets.group.treated",
};

// sessions-live FR-170: the points in « À traiter », « En discussion » and « Traités », one open at a time.
export function SheetPoints({
  sheet,
  openNumber,
  now,
  onOpen,
  onAnswer,
  discuss,
}: {
  sheet: QuestionSheet;
  openNumber: string | null;
  now: number;
  onOpen: (number: string | null) => void;
  // Resolves once saved; rejects with the reason, the text kept.
  onAnswer: (number: string, answer: Answer) => Promise<void>;
  // sessions-live FR-171: « Discuter », greyed with its reason (`question-sheet` BR-15).
  discuss: { block: string | null; onDiscuss: (number: string) => void };
}) {
  return (
    <>
      {groupsOf(sheet.points).map(({ group, points }) => (
        <section key={group} className={styles.group}>
          <h3 className={styles.groupTitle}>
            {t(GROUP_TITLES[group])}
            <span className={styles.count}>{points.length}</span>
          </h3>
          <div className={styles.rows}>
            {points.map((p) =>
              p.number === openNumber ? (
                <PointCard key={p.number} sheet={sheet} point={p} now={now} discuss={discuss} onFold={() => onOpen(null)} onAnswer={(answer) => onAnswer(p.number, answer)} />
              ) : (
                <button key={p.number} type="button" className={`${styles.row} ${kindClass(p)}`} onClick={() => onOpen(p.number)}>
                  <KindChip point={p} />
                  <span className={styles.main}>
                    <span className={styles.sub}>{p.title}</span>
                    <SourceTag sheet={sheet} point={p} />
                  </span>
                  <span className={styles.end}>
                    <PointMarks sheet={sheet} point={p} now={now} />
                  </span>
                  <ChevronRightIcon />
                </button>
              ),
            )}
          </div>
        </section>
      ))}
    </>
  );
}

// A point's kind sets its colour: a decision indigo, a question deep cyan.
function kindClass(point: SheetPoint) {
  return point.kind === "decision" ? styles.decision : styles.question;
}

// « Décision » or « Question ».
function kindText(point: SheetPoint) {
  return t(point.kind === "decision" ? "questionSheets.point.decision" : "questionSheets.point.question");
}

// A point's number in a chip of its kind's colour, with its kind's icon; filled on the point open, whose head writes
// the kind out, so that only a folded row's chip names it to screen readers.
function KindChip({ point, isFilled = false }: { point: SheetPoint; isFilled?: boolean }) {
  return (
    <span className={isFilled ? `${styles.chip} ${styles.filled}` : styles.chip} title={kindText(point)}>
      {point.kind === "decision" ? <ScaleIcon /> : <QuestionMarkIcon />}
      {!isFilled && <span className={styles.srOnly}>{`${kindText(point)} `}</span>}
      {point.number}
    </span>
  );
}

// On a sheet that gathers sub-sessions, the session a point comes from (« l'agent » for the agent's own).
function SourceTag({ sheet, point }: { sheet: QuestionSheet; point: SheetPoint }) {
  if (!sheet.isWithSubSessions) return null;
  return <span className={styles.source}>{point.source?.name ?? t("questionSheets.point.agent")}</span>;
}

// A point's marks: « Nouveau », « Modifié », « Retiré par la session », its send mark (`question-sheet` BR-09), its
// status or its discussion's state.
function PointMarks({ sheet, point: p, now }: { sheet: QuestionSheet; point: SheetPoint; now: number }) {
  const state = discussionStateOf(sheet, p);
  return (
    <>
      {p.isNew && <span className={styles.changed}>{t("questionSheets.point.new")}</span>}
      {p.previous !== null && !isTreated(p) && <span className={styles.changed}>{t("questionSheets.point.changed")}</span>}
      {p.isWithdrawn && <span className={styles.sent}>{t("questionSheets.point.withdrawn")}</span>}
      {p.send?.state === "changed" ? (
        <span className={styles.changed}>{t("questionSheets.send.changed")}</span>
      ) : (
        p.send !== null && (
          <span className={styles.sent} title={p.send.at === null ? undefined : t("questionSheets.send.sentAt", { time: dayTime(p.send.at, now).time })}>
            {t(p.send.state === "queued" ? "questionSheets.send.queued" : "questionSheets.send.sent")}
          </span>
        )
      )}
      {state !== null ? (
        <span className={`${styles.status} ${state === "answering" ? styles.working : styles.waiting}`}>
          {state === "answering" ? <i /> : <ReplyIcon />}
          {t(`questionSheets.discussion.${state}`)}
        </span>
      ) : (
        isTreated(p) && (
          <span className={`${styles.status} ${styles.treated}`}>
            {p.status === "validated" ? <CheckIcon /> : <ReplyIcon />}
            {statusText(p)}
          </span>
        )
      )}
    </>
  );
}

// One text of the session, with the text it replaced struck when the session changed it (`question-sheet` BR-07).
function PointText({ label, text, before }: { label: string; text: string; before: string | null | undefined }) {
  return (
    <div className={styles.text}>
      <span className={styles.label}>{label}</span>
      {before !== undefined && before !== null && before !== text && <del className={styles.before}>{before}</del>}
      <div className={before !== undefined && before !== text ? styles.after : undefined}>
        <MessageMarkdown text={text} />
      </div>
    </div>
  );
}

// sessions-live FR-170: the point open: its texts, « Ou écris ta réponse… » saved once left, « D'accord »; a treated one
// shows « Ta réponse » and « Modifier ».
function PointCard({
  sheet,
  point: p,
  now,
  discuss,
  onFold,
  onAnswer,
}: {
  sheet: QuestionSheet;
  point: SheetPoint;
  now: number;
  discuss: { block: string | null; onDiscuss: (number: string) => void };
  onFold: () => void;
  onAnswer: (answer: Answer) => Promise<void>;
}) {
  const [isEditing, setEditing] = useState(false);
  // `question-sheet` BR-06: the person's text not saved yet, else the point's own, so that a text saved elsewhere shows and
  // is never sent back emptied.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? p.text;
  const dirty = unsavedText(draft, p.text);
  const [save, setSave] = useState<{ kind: "saved" } | { kind: "failed"; reason: string } | null>(null);
  const isClosed = sheet.state === "closed";
  const isField = !isClosed && (!isTreated(p) || isEditing);
  const isDecision = p.kind === "decision";
  const answer = (body: Answer) =>
    onAnswer(body).then(
      () => {
        setSave({ kind: "saved" });
        setEditing(false);
        // A text typed further while it saved stays to save.
        setDraft((current) => (current === body.text ? null : current));
      },
      (error: Error) => setSave({ kind: "failed", reason: error.message }),
    );
  const changed: ReactNode = p.previous !== null && !isTreated(p) && (
    <div className={`${styles.note} ${styles.noteChanged}`}>
      <RefreshIcon />
      <span>
        <b>{t("questionSheets.point.changedAt", { time: dayTime(p.previous.at, now).time })}</b>{" "}
        {t(p.previous.status === "validated" ? "questionSheets.point.changedValidated" : "questionSheets.point.changedAnswered")}
      </span>
    </div>
  );
  return (
    <div
      className={`${styles.card} ${kindClass(p)}`}
      // `question-sheet` BR-06: saved once the point is left, never replaced by a read while typed; a move to « D'accord »
      // stays inside, so that its click carries the text with it.
      onBlur={(event) => {
        if (isField && dirty !== null && !event.currentTarget.contains(event.relatedTarget)) void answer({ text: dirty });
      }}
    >
      <div className={styles.cardHead}>
        <KindChip point={p} isFilled />
        <b className={styles.sub}>{p.title}</b>
        <span className={styles.kindName}>
          {kindText(p)}
          {sheet.isWithSubSessions && ` · ${p.source?.name ?? t("questionSheets.point.agent")}`}
        </span>
        <IconButton label={t("questionSheets.point.fold", { number: p.number })} onClick={onFold}>
          <ChevronDownIcon />
        </IconButton>
      </div>
      <div className={styles.meta}>
        <PointMarks sheet={sheet} point={p} now={now} />
      </div>
      {changed}
      <div className={styles.body}>
        <PointText label={t(isDecision ? "questionSheets.point.contextDecision" : "questionSheets.point.context")} text={p.context} before={p.previous?.context} />
        {p.proposal !== null && (
          <PointText label={t(isDecision ? "questionSheets.point.decisionLabel" : "questionSheets.point.recommendation")} text={p.proposal} before={p.previous === null ? undefined : p.previous.proposal} />
        )}
        {isField ? (
          <>
            <TextArea
              aria-label={t("questionSheets.point.field", { number: p.number })}
              placeholder={t("questionSheets.point.placeholder")}
              value={text}
              maxLength={SHEET_TEXT_MAX}
              rows={2}
              onChange={(event) => {
                setDraft(event.target.value === p.text ? null : event.target.value);
                setSave(null);
              }}
            />
            <div className={styles.acts}>
              {p.proposal !== null && (
                <Button size="sm" aria-pressed={p.isAgreed} onClick={() => void answer({ isAgreed: !p.isAgreed, ...(dirty === null ? {} : { text: dirty }) })}>
                  <CheckIcon />
                  {t("questionSheets.point.agree")}
                </Button>
              )}
              {!p.isWithdrawn && (
                <Button size="sm" disabled={discuss.block !== null} title={discuss.block ?? undefined} onClick={() => discuss.onDiscuss(p.number)}>
                  <ChatIcon />
                  {t("questionSheets.point.discuss")}
                </Button>
              )}
              {save?.kind === "saved" && <span className={styles.saved}>{t("questionSheets.point.saved")}</span>}
              {save?.kind === "failed" && (
                <span className={styles.failed} role="alert">
                  {t("questionSheets.point.saveFailed", { reason: save.reason })}
                </span>
              )}
            </div>
          </>
        ) : (
          isTreated(p) && (
            <>
              <div className={styles.text}>
                <span className={styles.label}>{t("questionSheets.point.yourAnswer")}</span>
                <p className={styles.answer}>{answerText(p)}</p>
              </div>
              {!isClosed && (
                <div className={styles.acts}>
                  <Button
                    size="sm"
                    onClick={() => {
                      setDraft(null);
                      setEditing(true);
                    }}
                  >
                    <PenIcon />
                    {t("questionSheets.point.edit")}
                  </Button>
                </div>
              )}
            </>
          )
        )}
      </div>
    </div>
  );
}
