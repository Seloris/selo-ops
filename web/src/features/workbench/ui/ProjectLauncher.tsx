import { useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Checkbox } from "../../../shared/ui/Checkbox.tsx";
import { BugIcon, PlayIcon, PlusIcon, SparkIcon, TerminalIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { Select } from "../../../shared/ui/Select.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import type { AgentKind } from "../../sessions/data/sessionView.ts";
import { AgentIcon } from "../../sessions/ui/AgentControls.tsx";
import { AttachButton, AttachmentDrop } from "../../sessions/ui/Attachments.tsx";
import { useAttachments, type UploadAttachment } from "../../sessions/ui/useAttachments.ts";
import type { RecetteMode } from "../../sessions/ui/newSession.ts";
import { launchModelOf, optionOf, presetModelOptions, type LaunchModel } from "../../settings/ui/launchModels.ts";
import { TICKET_TYPES, type TicketType } from "./board.ts";
import type { DevLaunchDefaults } from "./devLaunch.ts";
import { DevLaunchButton } from "./DevLaunchButton.tsx";
import { ticketOfText, type TicketChoice } from "./launcher.ts";
import { MULTI_MAX } from "./multiAction.ts";
import { launchSummaryOf, type CreateThen, type NewTicket, type Suggestion } from "./NewTicketDialog.tsx";
import { dueDateOf, fieldsOf, isDraftValid, proposedKeys, TicketForm, type TicketDraft } from "./TicketForm.tsx";
import { intakeTokensText } from "./ticketTokens.ts";
import { TYPE_COLOR, TYPE_ICON, typeLabel } from "./TicketParts.tsx";
import styles from "./ProjectLauncher.module.css";

// « Recherche » and « Recette », the entry's sessions (FR-36).
type Session = "researcher" | "qaTester";
export interface LauncherSession {
  kind: Session;
  label: string;
}
const SESSION_CLASSES: Record<Session, string | undefined> = { researcher: styles.researcher, qaTester: styles.qa };
const EMPTY_DRAFT: TicketDraft = { type: null, title: "", fields: {} };

// `workbench` FR-24, FR-36 to FR-41: the Dashboard Projet's « Nouveau ticket » entry. The ticket first: « Auto » or a
// type chosen by hand, then « Créer le ticket » or the dev launch button that creates it and hands it to the dev agent at
// once; Auto analyses first (« Analyser le prompt »), its proposal in a card of its own under the entry. The sessions
// after: « Recherche », « Recette » and « Session libre… ». No key launches it. `onDone` clears the text and closes it.
export function ProjectLauncher({
  fieldRef,
  sessions,
  choice,
  onChoice,
  ticketModel,
  models,
  launchDefaults,
  checkoutBranch,
  isTestQueueOn,
  launchBlock,
  devAgent,
  project,
  block,
  isPending,
  isCreating,
  error,
  onSuggest,
  onCreate,
  onUpload,
  onFullForm,
  onFreeSession,
  onAsk,
  onRecette,
}: {
  fieldRef: RefObject<HTMLTextAreaElement | null>;
  sessions: readonly LauncherSession[];
  // FR-36: « Auto » or the type chosen last, kept in this browser.
  choice: TicketChoice;
  onChoice(choice: TicketChoice): void;
  // « Modèle de saisie », for « Analyse en cours avec {modèle}… » (FR-47).
  ticketModel: string;
  // FR-41: each session's own model, undefined while unread (no « Modèle » then).
  models: { claudeCodeModel: string | null; presetOf(kind: AgentKind): LaunchModel | undefined } | null;
  launchDefaults: DevLaunchDefaults | undefined;
  // `dev-agent` BR-12: the project's base branch, for « Sur le checkout ».
  checkoutBranch: string | undefined;
  // FR-84: the project's « File de test » (`settings` BR-41).
  isTestQueueOn: boolean;
  // `ticket` BR-06: no dev agent, its reason; the launch disabled, the creation not.
  launchBlock: string | null;
  // « {projet}/dev », for the launch's grey line; the project's name, for an orchestrator's (FR-67).
  devAgent: string;
  project: string;
  // `sessions-live` FR-60's reason, disabling the sessions' buttons.
  block: string | null;
  isPending: boolean;
  isCreating: boolean;
  error: string | null;
  // Resolves the suggestion, or rejects with the refusal's words (FR-47); the run reads the images attached (`ticket` BR-03).
  onSuggest(text: string, attachments: string[]): Promise<Suggestion>;
  onCreate(ticket: NewTicket, then: CreateThen, onDone: () => void): void;
  // FR-55: stores one file attached to the ticket, of any type.
  onUpload: UploadAttachment;
  // FR-46: « Fiche complète… », the window in Manuel on the text.
  onFullForm(text: string, draft: TicketDraft, onDone: () => void): void;
  onFreeSession(text: string, onDone: () => void): void;
  onAsk(text: string, onDone: () => void): void;
  onRecette(choice: { mode: RecetteMode; text: string; model: LaunchModel | undefined }, onDone: () => void): void;
}) {
  const [text, setText] = useState("");
  const [isOpen, setOpen] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  // FR-37: Auto's run, inline: its phase, its suggestion and the fiche it fills, all open to change.
  const [phase, setPhase] = useState<"typing" | "analysing" | "proposed">("typing");
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [draft, setDraft] = useState<TicketDraft>(EMPTY_DRAFT);
  const [note, setNote] = useState<string | null>(null);
  const [isDeep, setDeep] = useState(false);
  const [recetteMode, setRecetteMode] = useState<RecetteMode>("targeted");
  const [model, setModel] = useState<LaunchModel | undefined>(undefined);
  // A run left by « Passer en manuel » or the entry cleared answers to nobody.
  const run = useRef(0);
  // FR-55: a ticket's files, pasted, dropped or picked in the entry.
  const attachments = useAttachments(onUpload, { tooMany: t("workbench.ticket.filesTooMany") });
  const done = () => {
    run.current++;
    attachments.clear();
    setText("");
    setOpen(false);
    setSession(null);
    setPhase("typing");
    setSuggestion(null);
    setDraft(EMPTY_DRAFT);
    setNote(null);
    setDeep(false);
    setRecetteMode("targeted");
    setModel(undefined);
  };
  const shown = isOpen || text !== "" || attachments.files.length > 0;
  const trimmed = text.trim();
  const hasText = trimmed !== "";
  const open = () => {
    fieldRef.current?.focus();
    setOpen(true);
  };
  const pickChoice = (next: TicketChoice) => {
    if (phase === "proposed" && next !== "auto") {
      // FR-47: a type switched keeps the texts.
      setDraft({ ...draft, type: next });
      return;
    }
    run.current++;
    setPhase("typing");
    setSession(null);
    setNote(null);
    onChoice(next);
    open();
  };
  const pickSession = (kind: Session) => {
    setSession(kind);
    setModel(undefined);
    open();
  };

  // FR-47: the suggestion fills the fiche; a run that fails turns back to the text, kept.
  const analyse = () => {
    const id = ++run.current;
    setPhase("analysing");
    setNote(null);
    onSuggest(trimmed, attachments.ids).then(
      (s) => {
        if (run.current !== id) return;
        setSuggestion(s);
        setDraft({ type: s.type, title: s.title, fields: s.fields, dueDate: draft.dueDate });
        setPhase("proposed");
      },
      (reason: unknown) => {
        if (run.current !== id) return;
        setPhase("typing");
        setNote(t("workbench.launcher.analyseFailed", { reason: reason instanceof Error ? reason.message : "" }));
      },
    );
  };
  const toManual = () => {
    run.current++;
    setPhase("typing");
    setNote(t("workbench.launcher.pickType"));
  };

  const isProposed = phase === "proposed" && suggestion !== null;
  // FR-37: the analysis' tokens beside its proposal, as the ticket's detail shows them (FR-49).
  const analysisTokens = isProposed ? intakeTokensText(suggestion.tokens ?? undefined) : null;
  // The ticket the buttons create: the fiche proposed, or the text under the type chosen by hand (FR-37).
  const manual = choice === "auto" ? null : { ...ticketOfText(trimmed, choice), type: choice };
  const shownType: TicketType | null = isProposed ? draft.type : manual?.type ?? null;
  const ticket: NewTicket | null = isProposed
    ? draft.type === null || !isDraftValid(draft)
      ? null
      : {
          type: draft.type,
          title: draft.title.trim(),
          fields: fieldsOf(draft),
          ...dueDateOf(draft),
          status: "new",
          intake: "auto",
          rawText: trimmed,
          suggestedType: suggestion.type,
          ...(suggestion.tokens === null ? {} : { intakeTokens: suggestion.tokens }),
        }
    : manual !== null && manual.title !== ""
      ? { type: manual.type, title: manual.title, fields: manual.fields, status: "new", intake: "manual", rawText: trimmed }
      : null;
  const create = (then: CreateThen) => {
    // FR-55: the files stored join the ticket created.
    if (ticket !== null) onCreate(attachments.ids.length === 0 ? ticket : { ...ticket, attachments: attachments.ids }, then, done);
  };
  const isAnalysing = phase === "analysing";
  const isBusy = isCreating || isPending || isAnalysing || attachments.isStoring;

  const preset = session === null ? undefined : models?.presetOf(session);
  const modelChoice = models && preset !== undefined && (
    <label className={styles.pill}>
      <span className={styles.pillName}>{t("workbench.launcher.model")}</span>
      <Select value={optionOf(model === undefined ? preset : model)} disabled={isPending} onChange={(event) => setModel(launchModelOf(event.target.value))}>
        {presetModelOptions(models.claudeCodeModel, preset, "settings.model.agent").map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </label>
  );

  const fullForm = (
    // FR-46: the window in Manuel on the text; in Auto, the text in every type's first field until a type is chosen.
    <button
      type="button"
      className={styles.link}
      disabled={isBusy}
      onClick={() => {
        const { title, fields } = ticketOfText(trimmed, manual?.type ?? "dev");
        onFullForm(text, manual === null ? { type: null, title, fields: fields.description === undefined ? {} : { description: trimmed, text: trimmed, observed: trimmed } } : { type: manual.type, title, fields }, done);
      }}
    >
      {t("workbench.launcher.fullForm")}
    </button>
  );
  const deep = (
    <label className={styles.check}>
      <Checkbox checked={isDeep} disabled={isBusy} onChange={(event) => setDeep(event.target.checked)} />
      {t("workbench.ticket.deepAtOnce")}
    </label>
  );

  const modelName = t(`workbench.ticket.model.${ticketModel}` as MessageKey);
  // FR-37: the buttons of a type chosen by hand, or of the proposal's type; an idea is created, never launched.
  const canCreate = ticket !== null;
  const createLabel = t(`workbench.ticket.create.${shownType ?? "none"}` as MessageKey);
  const ticketButtons =
    shownType === "idea" ? (
      <Button variant="primary" size="sm" disabled={!canCreate || isBusy} onClick={() => create({ launch: false, research: isDeep })}>
        <PlusIcon />
        {createLabel}
      </Button>
    ) : (
      <>
        <Button size="sm" disabled={!canCreate || isBusy} onClick={() => create({ launch: false, research: false })}>
          <PlusIcon />
          {createLabel}
        </Button>
        <DevLaunchButton
          label={t(shownType === "bug" ? "workbench.ticket.launchFix" : "workbench.ticket.launchDev")}
          icon={<PlayIcon />}
          variant="primary"
          disabled={!canCreate || isBusy}
          defaults={launchDefaults}
          checkoutBranch={checkoutBranch}
          summary={launchSummaryOf(shownType === "bug" ? "bug" : "dev", ticket?.title ?? "", devAgent)}
          orchestrator={{ devBlock: launchBlock, block, project, subject: ticket?.title ?? "" }}
          isTested={isTestQueueOn ? true : undefined}
          onLaunch={(choices, _place, mode, isTested) => create({ launch: true, research: false, choices, mode, isTested })}
        />
      </>
    );

  // The line under the chips and its buttons, by what is chosen (FR-37 to FR-39).
  let line: ReactNode;
  let buttons: ReactNode;
  if (session === "researcher") {
    line = <span className={styles.hint}>{t("workbench.launcher.researchHint", { label: sessions.find((s) => s.kind === "researcher")?.label ?? "" })}</span>;
    const reason = block ?? (hasText ? null : t("workbench.launcher.needText"));
    buttons = (
      <Button variant="primary" size="sm" disabled={reason !== null || isPending} title={reason ?? undefined} onClick={() => onAsk(trimmed, done)}>
        {t("workbench.launcher.researchGo")}
      </Button>
    );
  } else if (session === "qaTester") {
    line = (
      <>
        <Segmented
          label={t("workbench.launcher.recette")}
          value={recetteMode}
          onChange={setRecetteMode}
          options={[
            { value: "targeted" as const, label: t("workbench.qa.mode.targeted") },
            { value: "free" as const, label: t("workbench.qa.free") },
          ]}
        />
        {modelChoice}
        <span className={styles.hint}>{t("workbench.launcher.qaHint")}</span>
      </>
    );
    const reason = block ?? (recetteMode === "targeted" && !hasText ? t("sessions.new.qaNeedText") : null);
    buttons = (
      <Button variant="primary" size="sm" disabled={reason !== null || isPending} title={reason ?? undefined} onClick={() => onRecette({ mode: recetteMode, text: trimmed, model }, done)}>
        {t("workbench.launcher.qaGo")}
      </Button>
    );
  } else if (isProposed) {
    // FR-37: the entry folds to the text sent, frozen; the proposal and its buttons sit in their own card below.
    line = (
      <span className={styles.hint}>
        <SparkIcon />
        {t("workbench.launcher.analysed")}
      </span>
    );
    buttons = (
      <Button size="sm" variant="quiet" disabled={isCreating} onClick={() => setPhase("typing")}>
        {t("workbench.ticket.reanalyse")}
      </Button>
    );
  } else if (choice === "auto") {
    // FR-37: Auto before its proposal (or while it runs): « Analyser le prompt » alone.
    line = isAnalysing ? (
      <>
        <LoadingState>{t("workbench.ticket.analysing", { model: modelName })}</LoadingState>
        <button type="button" className={styles.link} onClick={toManual}>
          {t("workbench.ticket.toManual")}
        </button>
      </>
    ) : (
      <>
        {note !== null ? (
          <span className={styles.hint}>{note}</span>
        ) : (
          <span className={styles.hint}>
            <SparkIcon />
            {t("workbench.launcher.autoHint")}
          </span>
        )}
        {fullForm}
      </>
    );
    buttons = (
      <Button variant="primary" size="sm" disabled={!hasText || isBusy} onClick={analyse}>
        <SparkIcon />
        {t("workbench.launcher.analyse")}
      </Button>
    );
  } else {
    // A type chosen by hand.
    line = (
      <>
        {note !== null ? (
          <span className={styles.hint}>{note}</span>
        ) : shownType === "bug" ? (
          <span className={styles.hint}>
            <BugIcon />
            {t("workbench.launcher.bugHint")}
          </span>
        ) : null}
        {shownType === "idea" && deep}
        {fullForm}
      </>
    );
    buttons = ticketButtons;
  }

  const typeChip = (value: TicketChoice) => {
    const isPressed = session === null && (isProposed ? draft.type === value : choice === value);
    const label = value === "auto" ? t("workbench.ticket.auto") : typeLabel(value);
    return (
      <button
        key={value}
        type="button"
        className={styles.chip}
        style={{ "--chip": value === "auto" ? "var(--text)" : TYPE_COLOR[value] } as CSSProperties}
        aria-pressed={isPressed}
        aria-label={label}
        title={label}
        disabled={isAnalysing || isCreating}
        onClick={() => pickChoice(value)}
      >
        {value === "auto" ? <SparkIcon /> : TYPE_ICON[value]}
        <span className={styles.chipName}>{label}</span>
        {isProposed && suggestion.type === value && (
          <span className={styles.suggested}>
            <SparkIcon />
            {t("workbench.ticket.suggested")}
          </span>
        )}
      </button>
    );
  };
  const sessionChip = (s: LauncherSession) => (
    <button
      key={s.kind}
      type="button"
      className={`${styles.chip} ${styles.dest} ${SESSION_CLASSES[s.kind] ?? ""}`}
      aria-pressed={session === s.kind}
      title={s.label}
      disabled={isAnalysing}
      onClick={() => pickSession(s.kind)}
    >
      <AgentIcon kind={s.kind} />
      <span className={styles.chipName}>{t(s.kind === "researcher" ? "workbench.launcher.research" : "workbench.launcher.recette")}</span>
    </button>
  );
  const freeChip = (
    <button type="button" className={`${styles.chip} ${styles.dest} ${styles.free}`} aria-label={t("workbench.launcher.freeSession")} disabled={block !== null || isAnalysing} title={block ?? undefined} onClick={() => onFreeSession(trimmed, done)}>
      <TerminalIcon />
      <span className={styles.chipName}>{t("workbench.launcher.freeSession")}</span>
    </button>
  );

  // One tree whatever the state, so that the field keeps its focus when the first letter opens it.
  return (
    <div className={shown ? styles.open : styles.rest}>
      {!shown && (
        <div className={styles.restChips}>
          <span className={styles.types}>
            {TICKET_TYPES.map((type) => (
              <button key={type} type="button" className={styles.typeDot} style={{ "--chip": TYPE_COLOR[type] } as CSSProperties} aria-label={typeLabel(type)} title={typeLabel(type)} onClick={() => pickChoice(type)}>
                {TYPE_ICON[type]}
              </button>
            ))}
          </span>
          <span className={styles.dests}>
            {sessions.map((s) => (
              <button key={s.kind} type="button" className={`${styles.tile} ${SESSION_CLASSES[s.kind] ?? ""}`} aria-label={s.label} title={s.label} onClick={() => pickSession(s.kind)}>
                <AgentIcon kind={s.kind} />
              </button>
            ))}
          </span>
        </div>
      )}
      <div className={styles.fieldBox}>
        {/* FR-55: the ticket's files, hidden and not sent while a session is chosen. */}
        <AttachmentDrop attachments={session === null ? attachments : { ...attachments, files: [], refusal: null }}>
        <TextArea
          ref={fieldRef}
          aria-label={t("workbench.launcher.label")}
          rows={shown && !isProposed ? 3 : 1}
          value={text}
          maxLength={MULTI_MAX}
          placeholder={t("workbench.launcher.placeholder")}
          disabled={isPending || isAnalysing || isCreating || isProposed}
          onChange={(event) => setText(event.target.value)}
        />
        </AttachmentDrop>
      </div>
      {!shown && (
        <>
          <span className={styles.restFree}>
            <Button size="sm" variant="quiet" disabled={block !== null} title={block ?? undefined} onClick={() => onFreeSession("", done)}>
              <TerminalIcon />
              {t("workbench.launcher.freeSession")}
            </Button>
          </span>
          <Button variant="primary" onClick={open}>
            <PlusIcon />
            <span className={styles.newLabel}>{t("workbench.ticket.new")}</span>
          </Button>
        </>
      )}
      {shown && (
        <>
          {!isProposed && (
            <div className={styles.chips}>
              <span className={styles.chipsLabel}>{t("workbench.launcher.ticket")}</span>
              <div className={styles.group} role="group" aria-label={t("workbench.launcher.ticket")}>
                {(["auto", ...TICKET_TYPES] as const).map(typeChip)}
              </div>
              {!isAnalysing && (
                <>
                  <span className={styles.sep} aria-hidden="true" />
                  <span className={styles.chipsLabel}>{t("workbench.launcher.session")}</span>
                  <div className={styles.group} role="group" aria-label={t("workbench.launcher.session")}>
                    {sessions.map(sessionChip)}
                    {freeChip}
                  </div>
                </>
              )}
              <span className={styles.count}>{t("sessions.reply.count", { count: text.length, max: MULTI_MAX })}</span>
            </div>
          )}
          <div className={styles.actions}>
            <div className={styles.line}>{line}</div>
            <div className={styles.buttons}>
              {session === null && <AttachButton attachments={attachments} disabled={isCreating} label={t("workbench.ticket.attach")} accept={undefined} />}
              {buttons}
            </div>
          </div>
          {isProposed && (
            // FR-37: Claude's proposal in its own card, the type's stripe at its left edge, the board moved down.
            <section className={styles.proposal} style={{ "--stripe": TYPE_COLOR[shownType ?? suggestion.type] } as CSSProperties} aria-label={t("workbench.launcher.proposal")}>
              <div className={styles.proposalHead}>
                <h3 className={styles.proposalTitle}>
                  <SparkIcon />
                  {t("workbench.launcher.proposal")}
                </h3>
                <span className={styles.modelPill}>
                  <SparkIcon />
                  {modelName}
                </span>
                <div className={`${styles.group} ${styles.proposalTypes}`} role="group" aria-label={t("workbench.launcher.ticket")}>
                  {TICKET_TYPES.map(typeChip)}
                </div>
              </div>
              {(suggestion.reason !== "" || analysisTokens !== null) && (
                <div className={styles.proposalHead}>
                  {suggestion.reason !== "" && <span className={styles.reason}>{t("workbench.ticket.reason", { reason: suggestion.reason })}</span>}
                  {analysisTokens !== null && (
                    <span className={styles.reason} title={analysisTokens.hint}>
                      {analysisTokens.label}
                    </span>
                  )}
                </div>
              )}
              <TicketForm draft={draft} onChange={setDraft} suggested={{ type: suggestion.type, reason: suggestion.reason, keys: proposedKeys(suggestion, draft) }} disabled={isCreating} isTypeShown={false} />
              <div className={styles.proposalFoot}>
                {shownType === "idea" && deep}
                <div className={styles.buttons}>{ticketButtons}</div>
              </div>
            </section>
          )}
          {error !== null && session === null && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
        </>
      )}
    </div>
  );
}
