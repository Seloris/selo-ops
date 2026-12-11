import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Checkbox } from "../../../shared/ui/Checkbox.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { BackIcon, CheckIcon, ChevronRightIcon } from "../../../shared/ui/icons.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import type { SessionWait } from "../data/sessionView.ts";
import type { WaitAnswerBody } from "../data/useAnswerWaitMutation.ts";
import { QuestionHead, WaitView } from "./WaitView.tsx";
import { isNearLimit, REPLY_MAX as ANSWER_MAX } from "./reply.ts";
import { answersOf, isAnswerComplete, isAnswered, isLabelsOnly, isOneTap, otherConfirmOf, permissionAnswerOf, type AnswerDraft } from "./waits.ts";
import styles from "./WaitAnswerForm.module.css";

type Question = NonNullable<SessionWait["questions"]>[number];

// sessions-live FR-75: the answer to a wait « en attente », in the detail. A single question with one choice sends the
// option tapped, or its text; several questions show one at a time, as slides, and send with « Envoyer », like a
// multi-select, once each has an option or a text; « Autre réponse » unfolds each question's text field; a permission is
// allowed, or denied with an optional message. While sent, every control waits and the button pressed reads « Envoi… »; a
// failure shows its reason above the buttons, the answer kept. Every wait may instead be released to Claude Code's
// dialog, with no confirmation. FR-19: the tabs, the question and the buttons stay in sight, the options alone scroll.
export function WaitAnswerForm({
  wait,
  now,
  isAlone,
  isPhone,
  end,
  isPending,
  isDisabled,
  error,
  onSend,
  onDraft,
}: {
  wait: SessionWait;
  now: number;
  // The dock's only wait: its band names a permission's tool, and its parts share the dock's height.
  isAlone: boolean;
  // On a phone « Autre réponse… » and `end` scroll with the options.
  isPhone: boolean;
  end?: ReactNode;
  // This wait's answer is under way.
  isPending: boolean;
  // Another answer of the page is under way: one at a time.
  isDisabled: boolean;
  error: string | null;
  onSend: (body: WaitAnswerBody) => void;
  // sessions-live FR-177: the options picked and texts typed, for « Répondre » to answer the rest of the set.
  onDraft?: (draft: AnswerDraft) => void;
}) {
  const [draft, setDraft] = useState<AnswerDraft>({});
  useEffect(() => onDraft?.(draft), [draft, onDraft]);
  const [message, setMessage] = useState("");
  const [pressed, setPressed] = useState<string | null>(null);
  // The slide shown when there are several questions, and the questions whose « Autre réponse » is unfolded.
  const [chosenSlide, setSlide] = useState(0);
  // A set of questions shrinks when its first wait goes before the next (FR-75): the slide stays on one of its questions.
  const slide = Math.min(chosenSlide, Math.max(0, (wait.questions ?? []).length - 1));
  const [opened, setOpened] = useState<readonly string[]>([]);
  // What takes the focus once mounted: the new slide after a pick moved on, or the text field just unfolded.
  const focusNext = useRef<string | null>(null);
  const focusIf = (key: string) => (element: HTMLElement | null) => {
    if (element && focusNext.current === key) {
      focusNext.current = null;
      element.focus();
    }
  };
  const legendId = useId();
  const missingId = useId();
  // The tabs scroll sideways: the current one comes into view, never moving what holds them.
  const tabs = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = tabs.current;
    const current = box?.querySelector('[aria-pressed="true"]');
    if (!box || !current) return;
    const [outer, inner] = [box.getBoundingClientRect(), current.getBoundingClientRect()];
    // Part of its neighbour stays in sight.
    const margin = 44;
    if (inner.left < outer.left + margin) box.scrollLeft += inner.left - outer.left - margin;
    else if (inner.right > outer.right - margin) box.scrollLeft += inner.right - outer.right + margin;
  }, [slide]);
  const give = (least: number) => (isAlone ? least : undefined);
  const questions = wait.questions ?? [];
  const isLocked = isPending || isDisabled;
  const sending = (key: string, label: string) => (isPending && pressed === key ? t("sessions.wait.sending") : label);
  const send = (key: string, body: WaitAnswerBody) => {
    setPressed(key);
    onSend(body);
  };
  const release = (
    <Button size="sm" variant="quiet" disabled={isLocked} onClick={() => send("release", { release: true })}>
      {sending("release", t("sessions.wait.release"))}
    </Button>
  );
  const edit = (q: Question, change: Partial<AnswerDraft[string]>) =>
    setDraft((d) => ({ ...d, [q.question]: { picked: d[q.question]?.picked ?? [], text: d[q.question]?.text ?? "", ...change } }));

  if (wait.kind === "permission") {
    return (
      <div className={styles.answer}>
        <div className={styles.scroll} data-give={give(33)}>
          <WaitView wait={wait} now={now} isToolNamed={!isAlone} />
          {end}
        </div>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <div className={styles.foot}>
          <div className={styles.message}>
            <TextArea
              isGrowing
              rows={1}
              aria-label={t("sessions.wait.message")}
              placeholder={t("sessions.wait.message")}
              value={message}
              maxLength={ANSWER_MAX}
              disabled={isLocked}
              onChange={(event) => setMessage(event.target.value)}
            />
          </div>
          {release}
          <Button size="sm" disabled={isLocked} onClick={() => send("deny", permissionAnswerOf("deny", message))}>
            {sending("deny", t("sessions.wait.deny"))}
          </Button>
          <Button size="sm" variant="primary" disabled={isLocked} onClick={() => send("allow", permissionAnswerOf("allow", message))}>
            {sending("allow", t("sessions.wait.allow"))}
          </Button>
        </div>
      </div>
    );
  }

  const isTap = isOneTap(questions);
  const isSlides = questions.length > 1;
  const last = questions.length - 1;
  const isOtherOpen = (q: Question) => opened.includes(q.question);
  // A single tap-to-send question is buttons only: « Envoyer » shows once its « Autre réponse » is unfolded.
  const hasSend = !isTap || questions.some(isOtherOpen);
  // An empty header reads as none, as QuestionHead does.
  const tabLabel = (q: Question, index: number) => q.header || t("sessions.wait.question", { n: index + 1 });
  const q = questions[slide];
  const pick = (q: Question, label: string) => {
    edit(q, { picked: [label] });
    if (isSlides && slide < last) {
      focusNext.current = "slide";
      setSlide(slide + 1);
    }
  };
  const canSend = !isLocked && isAnswerComplete(questions, draft);
  // Why « Envoyer » waits in a set: the tabs still without an answer.
  const unanswered = questions.flatMap((each, index) => (isAnswered(each, draft) ? [] : [tabLabel(each, index)]));
  const missing = isSlides && unanswered.length > 0 ? t("sessions.wait.missing", { names: unanswered.join(", ") }) : null;
  const submit = () => {
    if (canSend) send("send", { answers: answersOf(questions, draft) });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) return submit();
    // Entrée confirms « Autre réponse » as a tap on an option would; Maj+Entrée keeps a new line.
    const next = otherConfirmOf(questions, draft, slide);
    if (next === "send") submit();
    else if (next !== null) {
      focusNext.current = "slide";
      setSlide(next);
    }
  };
  // No question in the export: the wait can still be released.
  if (q === undefined)
    return (
      <div className={styles.answer}>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <div className={styles.foot}>{release}</div>
        {end}
      </div>
    );
  const picked = draft[q.question]?.picked ?? [];
  const text = draft[q.question]?.text ?? "";
  const other = !isOtherOpen(q) && (
    <Button
      size="sm"
      variant="ghost"
      disabled={isLocked}
      onClick={() => {
        focusNext.current = q.question;
        setOpened((o) => [...o, q.question]);
      }}
    >
      {t("sessions.wait.otherOpen")}
    </Button>
  );
  return (
    <form
      className={styles.answer}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {wait.agentId !== null && (
        <span>
          <Tag size="sm">{t("sessions.wait.subagent")}</Tag>
        </span>
      )}
      {isSlides && (
        <div className={styles.slides}>
          <div ref={tabs} className={styles.tabs}>
            <Segmented
              label={t("sessions.wait.questions")}
              value={String(slide)}
              onChange={(index) => setSlide(Number(index))}
              options={questions.map((each, index) => {
                const label = tabLabel(each, index);
                if (!isAnswered(each, draft)) return { value: String(index), label, disabled: isLocked };
                const answer = [answersOf([each], draft)[each.question] ?? []].flat().join(", ");
                return { value: String(index), label, disabled: isLocked, icon: <CheckIcon />, title: answer, ariaLabel: `${label} · ${t("sessions.wait.answered", { answer })}` };
              })}
            />
          </div>
          <span className={styles.step}>{t("sessions.wait.step", { index: slide + 1, count: questions.length })}</span>
          <IconButton label={t("sessions.wait.previous")} disabled={isLocked || slide === 0} onClick={() => setSlide(slide - 1)}>
            <BackIcon />
          </IconButton>
          <IconButton label={t("sessions.wait.next")} disabled={isLocked || slide === last} onClick={() => setSlide(slide + 1)}>
            <ChevronRightIcon />
          </IconButton>
        </div>
      )}
      {/* Keyed by the slide: the next question opens at its top. */}
      <div key={`question-${slide}`} id={legendId} className={styles.ask} data-give={give(33)}>
        {isSlides ? <b>{q.question}</b> : <QuestionHead question={q} />}
      </div>
      <div key={`options-${slide}`} className={styles.scroll} data-give={give(48)}>
        <fieldset
          ref={focusIf("slide")}
          tabIndex={isSlides ? -1 : undefined}
          aria-labelledby={legendId}
          className={`${styles.question} ${isSlides ? styles.slide : ""}`}
          disabled={isLocked}
        >
          <div className={`${styles.options} ${isLabelsOnly(q) ? styles.row : ""}`}>
            {q.options.map((o) =>
              q.multiSelect ? (
                <label key={o.label} className={styles.check}>
                  <Checkbox
                    checked={picked.includes(o.label)}
                    onChange={(event) => edit(q, { picked: event.target.checked ? [...picked, o.label] : picked.filter((l) => l !== o.label) })}
                  />
                  <span className={styles.option}>
                    <span>{o.label}</span>
                    {o.description && <span className={styles.muted}>{o.description}</span>}
                  </span>
                </label>
              ) : (
                <button
                  key={o.label}
                  type="button"
                  className={`${styles.choice} ${picked.includes(o.label) ? styles.picked : ""}`}
                  aria-pressed={isTap ? undefined : picked.includes(o.label)}
                  onClick={() => (isTap ? send(`option:${o.label}`, { answers: { [q.question]: o.label } }) : pick(q, o.label))}
                >
                  <span className={styles.option}>
                    <b>{sending(`option:${o.label}`, o.label)}</b>
                    {o.description && <span className={styles.muted}>{o.description}</span>}
                  </span>
                </button>
              ),
            )}
          </div>
          {q.multiSelect && <span className={styles.muted}>{t("sessions.wait.multi")}</span>}
          {isOtherOpen(q) && (
            <>
              <Field label={t("sessions.wait.other")} error={null}>
                {(control) => (
                  <TextArea
                    {...control}
                    isGrowing
                    rows={1}
                    value={text}
                    maxLength={ANSWER_MAX}
                    ref={focusIf(q.question)}
                    enterKeyHint="send"
                    onChange={(event) => edit(q, { text: event.target.value })}
                    onKeyDown={onKeyDown}
                  />
                )}
              </Field>
              {isNearLimit(text) && <span className={styles.count}>{t("sessions.reply.count", { count: text.length, max: ANSWER_MAX })}</span>}
            </>
          )}
        </fieldset>
        {isPhone && other && <span>{other}</span>}
        {end}
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.foot}>
        {!isPhone && other}
        <span className={styles.spacer} />
        {release}
        {hasSend && (
          <Button type="submit" size="sm" variant="primary" disabled={!canSend} title={t("sessions.wait.shortcut")} aria-describedby={missing ? missingId : undefined}>
            {sending("send", t("sessions.wait.send"))}
          </Button>
        )}
      </div>
      {missing && (
        <p id={missingId} className={styles.muted}>
          {missing}
        </p>
      )}
    </form>
  );
}
