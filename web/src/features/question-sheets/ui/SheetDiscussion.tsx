import { useState, type ReactNode } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Dropdown, DropdownItem } from "../../../shared/ui/Dropdown.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { CheckIcon, ChatIcon, CloseIcon, PlusIcon, ReplyIcon, SendIcon } from "../../../shared/ui/icons.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import { MessageMarkdown } from "../../sessions/ui/MessageMarkdown.tsx";
import { tabNameOf, type Conclusion, type DiscussionTab } from "./discussionView.ts";
import type { SheetDiscussion, SheetPoint } from "./sheetView.ts";
import styles from "./SheetDiscussion.module.css";

// `question-sheet` BR-10: a message holds 2000 characters at most.
const MESSAGE_MAX = 2000;

type State = SheetDiscussion["state"];

const TONES: Record<State, string> = { answering: styles.working ?? "", "to-validate": styles.waiting ?? "", "your-turn": styles.waiting ?? "", ended: styles.ended ?? "" };

// `question-sheet` BR-12: « Claude répond… », « Conclusion à valider », « À toi de répondre », « Terminée ».
export function DiscussionBadge({ state }: { state: State }) {
  return (
    <span className={`${styles.badge} ${TONES[state]}`}>
      {state === "answering" ? <i /> : state === "ended" ? <CheckIcon /> : <ReplyIcon />}
      {t(`questionSheets.discussion.${state}`)}
    </span>
  );
}

// sessions-live FR-172: the tabs atop the discussion column, each with its state's dot.
export function DiscussionTabs({ tabs, active, onPick }: { tabs: DiscussionTab[]; active: string; onPick: (key: string) => void }) {
  return (
    <div className={styles.tabs} role="tablist" aria-label={t("questionSheets.discussion.tabs")}>
      {tabs.map((tab) => {
        const name = tabNameOf(tab);
        const state = tab.discussion?.state;
        const stateText = state === undefined ? null : t(`questionSheets.discussion.${state}`);
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={tab.key === active}
            className={styles.tab}
            title={stateText ?? undefined}
            aria-label={stateText === null ? name : t("questionSheets.discussion.tabState", { name, state: stateText })}
            onClick={() => onPick(tab.key)}
          >
            {state !== undefined && <span className={`${styles.dot} ${TONES[state]}`} />}
            {name}
          </button>
        );
      })}
    </div>
  );
}

// FR-171, FR-172: its head: its name, its state, « Fermer cette discussion » on one opened apart.
export function DiscussionHead({ title, hint, state, onClose }: { title: string; hint: string; state: State | null; onClose: (() => void) | null }) {
  return (
    <div className={styles.head}>
      <div className={styles.headRow}>
        <b className={styles.title}>{title}</b>
        {state !== null && <DiscussionBadge state={state} />}
        {onClose !== null && (
          <IconButton label={t("questionSheets.discussion.close")} onClick={onClose}>
            <CloseIcon />
          </IconButton>
        )}
      </div>
      <span className={styles.hint}>{hint}</span>
    </div>
  );
}

// Before « Fiche »'s first message, or a closed sheet that had none.
export function DiscussionEmpty({ isClosed }: { isClosed: boolean }) {
  return (
    <div className={styles.empty}>
      <ChatIcon />
      {isClosed ? (
        <p>{t("questionSheets.discussion.none")}</p>
      ) : (
        <>
          <b>{t("questionSheets.discussion.emptyTitle")}</b>
          <p>{t("questionSheets.discussion.emptyText")}</p>
        </>
      )}
    </div>
  );
}

// FR-171: a message's points, in its head.
export const NumberTags = ({ numbers }: { numbers: readonly string[] }) => (
  <>
    {numbers.map((n) => (
      <span key={n} className={styles.chip}>
        {n}
      </span>
    ))}
  </>
);

// `question-sheet` BR-11: a conclusion that could not be read, its message left as text.
export const UnreadableNote = ({ reason }: { reason: string }) => <p className={styles.unreadable}>{t("questionSheets.discussion.unreadable", { reason })}</p>;

// FR-172: the conclusions proposed under one message: per point its text, the person's own text when there is one,
// « Accepter » or « Remplacer ma réponse », and « Non »; then each one accepted as « Conclusion acceptée ».
export function Conclusions({
  conclusions,
  points,
  isReadOnly,
  isPending,
  onSettle,
}: {
  conclusions: Conclusion[];
  points: Pick<SheetPoint, "number" | "title" | "text">[];
  isReadOnly: boolean;
  isPending: boolean;
  onSettle: (conclusion: Conclusion, action: "accept" | "replace" | "refuse") => void;
}) {
  const waiting = conclusions.filter((c) => c.state === "waiting");
  const pointOf = (c: Conclusion) => points.find((p) => p.number === c.number);
  const label = (c: Conclusion) => {
    const p = pointOf(c);
    return p === undefined ? c.number : `${c.number} · ${p.title}`;
  };
  return (
    <>
      {waiting.length > 0 && (
        <div className={styles.conclusion}>
          <b>{t("questionSheets.conclusion.proposed")}</b>
          {waiting.map((c) => {
            const own = pointOf(c)?.text.trim() ?? "";
            return (
              <div key={c.id} className={styles.one}>
                <span className={styles.label}>{label(c)}</span>
                <MessageMarkdown text={c.text} />
                {own !== "" && <p className={styles.hint}>{t("questionSheets.conclusion.yourText", { text: own })}</p>}
                {!isReadOnly && (
                  <div className={styles.acts}>
                    <Button size="sm" disabled={isPending} onClick={() => onSettle(c, own === "" ? "accept" : "replace")}>
                      <CheckIcon />
                      {t(own === "" ? "questionSheets.conclusion.accept" : "questionSheets.conclusion.replace")}
                    </Button>
                    <Button size="sm" variant="ghost" disabled={isPending} onClick={() => onSettle(c, "refuse")}>
                      {t("questionSheets.conclusion.refuse")}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {conclusions
        .filter((c) => c.state === "accepted")
        .map((c) => (
          <div key={c.id} className={styles.accepted}>
            <span className={styles.label}>
              <CheckIcon />
              {t("questionSheets.conclusion.accepted")} <span className={styles.chip}>{c.number}</span>
            </span>
            <MessageMarkdown text={c.text} />
          </div>
        ))}
    </>
  );
}

// FR-171: the discussion's field: on « Fiche », its points (« Ajouter un point », « ✕ ») and « Ouvrir à part »; a text of
// 2000 characters with dictation; « Envoyer », « Mettre en attente » while it works. A refused message keeps its text.
export function DiscussionField({
  placeholder,
  text,
  numbers,
  addable,
  isQueue,
  isPending,
  block,
  error,
  onText,
  onNumbers,
  onSend,
  onOpenApart,
}: {
  placeholder: string;
  text: string;
  // Null on a discussion opened apart: its points are its own.
  numbers: readonly string[] | null;
  addable: Pick<SheetPoint, "number" | "title">[];
  isQueue: boolean;
  isPending: boolean;
  // Why nothing can be sent (an archived session, `question-sheet` BR-15).
  block: string | null;
  error: string | null;
  onText: (text: string) => void;
  onNumbers: (numbers: string[]) => void;
  onSend: () => void;
  onOpenApart: () => void;
}) {
  const [isAddOpen, setAddOpen] = useState(false);
  const canSend = text.trim() !== "" && !isPending && block === null;
  const chips: ReactNode = numbers !== null && (
    <div className={styles.chips} aria-label={t("questionSheets.discussion.points")}>
      {numbers.map((n) => (
        <span key={n} className={styles.chip}>
          {n}
          <button type="button" className={styles.remove} aria-label={t("questionSheets.discussion.removePoint", { number: n })} onClick={() => onNumbers(numbers.filter((x) => x !== n))}>
            <CloseIcon />
          </button>
        </span>
      ))}
      {addable.length > 0 && (
        <Dropdown
          trigger={
            <>
              <PlusIcon />
              {t("questionSheets.discussion.addPoint")}
            </>
          }
          size="sm"
          isFloating
          isOpen={isAddOpen}
          onToggle={() => setAddOpen((o) => !o)}
          onClose={() => setAddOpen(false)}
          closeLabel={t("questionSheets.entry.close")}
          panelLabel={t("questionSheets.discussion.addPoint")}
        >
          {addable.map((p) => (
            <DropdownItem
              key={p.number}
              icon={<PlusIcon />}
              label={`${p.number} · ${p.title}`}
              onSelect={() => {
                setAddOpen(false);
                onNumbers([...numbers, p.number]);
              }}
            />
          ))}
        </Dropdown>
      )}
    </div>
  );
  return (
    <form
      className={styles.field}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) onSend();
      }}
    >
      {chips}
      <TextArea
        aria-label={t("questionSheets.discussion.field")}
        placeholder={placeholder}
        value={text}
        maxLength={MESSAGE_MAX}
        rows={2}
        onChange={(event) => onText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && canSend) {
            event.preventDefault();
            onSend();
          }
        }}
      />
      {block !== null && <p className={styles.hint}>{block}</p>}
      {error !== null && <ErrorMessage>{error}</ErrorMessage>}
      <div className={styles.acts}>
        <span className={styles.spacer} />
        {numbers !== null && (
          <Button type="button" size="sm" variant="ghost" disabled={!canSend || numbers.length === 0} onClick={onOpenApart}>
            {t("questionSheets.discussion.openApart")}
          </Button>
        )}
        <Button type="submit" size="sm" variant="primary" disabled={!canSend}>
          <SendIcon />
          {t(isQueue ? "questionSheets.discussion.queue" : "questionSheets.discussion.send")}
        </Button>
      </div>
    </form>
  );
}
