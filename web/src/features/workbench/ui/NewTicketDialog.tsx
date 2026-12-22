import { useRef, useState } from "react";
import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { readStored, writeStored } from "../../../shared/lib/storage.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Checkbox } from "../../../shared/ui/Checkbox.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { PlayIcon, SparkIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Modal } from "../../../shared/ui/Modal.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import type { TicketFields, TicketTokens, TicketType } from "./board.ts";
import type { DevLaunch, DevLaunchDefaults } from "./devLaunch.ts";
import { DevLaunchButton } from "./DevLaunchButton.tsx";
import { columnLabel } from "./TicketBoard.tsx";
import { dueDateOf, fieldsOf, isDraftValid, proposedKeys, TicketForm, type TicketDraft } from "./TicketForm.tsx";
import { MULTI_MAX } from "./multiAction.ts";
import { AttachButton, AttachmentDrop } from "../../sessions/ui/Attachments.tsx";
import { useAttachments, type UploadAttachment } from "../../sessions/ui/useAttachments.ts";
import styles from "./Tickets.module.css";

// `workbench` FR-46: Auto by default, then the mode chosen last, kept in this browser.
const MODE_KEY = "selo-ops/workbench/ticket-mode";
type Mode = "auto" | "manual";
export interface Suggestion {
  type: TicketType;
  reason: string;
  title: string;
  fields: TicketFields;
  model: string;
  tokens: TicketTokens | null;
}
// `launch`: handed to the dev agent at once (`ticket` BR-06), with the menu's choices (`choices`, FR-53).
export interface CreateThen {
  launch: boolean;
  research: boolean;
  choices?: DevLaunch | undefined;
  // FR-67: to an orchestrator instead (`ticket` BR-24).
  mode?: "orchestrator" | undefined;
  // FR-84: « Passer par la file de test », once changed.
  isTested?: boolean | undefined;
}
// FR-53: the grey line of a create-and-launch menu: what is created, then handed to whom.
export const launchSummaryOf = (type: "dev" | "bug", title: string, agent: string) => {
  const line = title.trim();
  return t(`workbench.ticket.launchSummary.${type}` as MessageKey, { agent, title: line.length <= 60 ? line : `${line.slice(0, 59).trimEnd()}…` });
};
export interface NewTicket {
  type: TicketType;
  title: string;
  fields: TicketFields;
  status: "new" | "accepted";
  intake: Mode;
  rawText?: string;
  suggestedType?: TicketType;
  intakeTokens?: TicketTokens;
  attachments?: string[];
  // `ticket` BR-20: « Créer un bug » of a recette's check.
  source?: TicketInput["source"];
  reportedSessionId?: TicketInput["reportedSessionId"];
  // `ticket` BR-21: its due date.
  dueDate?: string;
}
type TicketInput = components["schemas"]["TicketInput"];

// A text kept for a manual entry: its first words as the title, the whole text in the type's first field.
const draftOf = (text: string, type: TicketType | null): TicketDraft => {
  const line = text.replace(/\s+/g, " ").trim();
  return { type, title: line.length <= 80 ? line : `${line.slice(0, 79).trimEnd()}…`, fields: line.length <= 80 ? {} : { description: text, text, observed: text } };
};

// `workbench` FR-46, FR-47: « Nouveau ticket ». Auto: a free text, « Analyser », one quick run with no tool (`ticket`
// BR-03), its suggestion's type and fiche marked and open to change; « Passer en manuel » leaves the run and keeps the
// text, as does a run that fails or lasts. Manuel: the type chosen by hand, its fiche empty. « Créer » waits for a type and
// a title; a dev or a bug may be launched at once, with its launch choices (FR-53), an idea deepened at once.
export function NewTicketDialog({
  initial,
  status,
  model,
  isPending,
  error,
  launchBlock,
  orchestratorBlock,
  project,
  launchDefaults,
  checkoutBranch,
  isTestQueueOn,
  agent,
  onSuggest,
  onCreate,
  onUpload,
  freeSession,
  onClose,
}: {
  initial: { text: string; draft: TicketDraft | null };
  status: "new" | "accepted";
  // « Modèle de saisie », for « Analyse en cours… ».
  model: string;
  isPending: boolean;
  error: string | null;
  launchBlock: string | null;
  // FR-67: why no orchestrator can start (`sessions-live` FR-60); `project`, its name, for the menu's lines.
  orchestratorBlock: string | null;
  project: string;
  // FR-53: « Créer et lancer »'s menu; `agent`, « {projet}/dev », for its grey line.
  launchDefaults: DevLaunchDefaults | undefined;
  // `dev-agent` BR-12: the project's base branch, for « Sur le checkout ».
  checkoutBranch: string | undefined;
  // FR-84: the project's « File de test » (`settings` BR-41).
  isTestQueueOn: boolean;
  agent: string;
  // Resolves the suggestion, or rejects with the refusal's words.
  onSuggest(text: string): Promise<Suggestion>;
  onCreate(ticket: NewTicket, then: CreateThen): void;
  // FR-55: stores one file attached to the ticket, of any type.
  onUpload: UploadAttachment;
  // « Session libre… »: the window closes and « Nouvelle session » opens on the text typed so far; `block`, why it cannot.
  freeSession: { block: string | null; onOpen(text: string): void };
  onClose(): void;
}) {
  const attachments = useAttachments(onUpload, { tooMany: t("workbench.ticket.filesTooMany") });
  const [mode, setModeState] = useState<Mode>(() => (initial.draft !== null ? "manual" : readStored(MODE_KEY) === "manual" ? "manual" : "auto"));
  const [text, setText] = useState(initial.text);
  const [phase, setPhase] = useState<"typing" | "analysing" | "proposed">("typing");
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [draft, setDraft] = useState<TicketDraft>(initial.draft ?? draftOf(initial.text, null));
  const [note, setNote] = useState<string | null>(null);
  const [isDeep, setDeep] = useState(false);
  // A run left by « Passer en manuel » or the window closed answers to nobody.
  const run = useRef(0);
  const setMode = (next: Mode) => {
    writeStored(MODE_KEY, next);
    setModeState(next);
  };
  const toManual = (why: string | null) => {
    run.current++;
    setMode("manual");
    setPhase("typing");
    setNote(why);
    if (suggestion === null && text.trim() !== "") setDraft(draftOf(text, draft.type));
  };
  const analyse = () => {
    const id = ++run.current;
    setPhase("analysing");
    setNote(null);
    onSuggest(text.trim()).then(
      (s) => {
        if (run.current !== id) return;
        setSuggestion(s);
        setDraft({ type: s.type, title: s.title, fields: s.fields, dueDate: draft.dueDate });
        setPhase("proposed");
      },
      (reason: unknown) => {
        if (run.current === id) toManual(t("workbench.ticket.analyseFailed", { reason: reason instanceof Error ? reason.message : "" }));
      },
    );
  };
  const isForm = mode === "manual" || phase === "proposed";
  const isAuto = mode === "auto" && suggestion !== null && phase === "proposed";
  const create = (then: CreateThen) => {
    if (draft.type === null) return;
    onCreate(
      {
        type: draft.type,
        title: draft.title.trim(),
        fields: fieldsOf(draft),
        ...dueDateOf(draft),
        status,
        intake: isAuto ? "auto" : "manual",
        ...(text.trim() === "" ? {} : { rawText: text.trim() }),
        ...(isAuto && suggestion !== null ? { suggestedType: suggestion.type, ...(suggestion.tokens === null ? {} : { intakeTokens: suggestion.tokens }) } : {}),
        ...(attachments.ids.length === 0 ? {} : { attachments: attachments.ids }),
      },
      then,
    );
  };
  const keys = suggestion === null ? new Set<string>() : proposedKeys(suggestion, draft);

  const footer = (
    <div className={styles.dialogFoot}>
      <button type="button" className={`${styles.linkButton} ${styles.freeLink}`} disabled={freeSession.block !== null || isPending || phase === "analysing"} title={freeSession.block ?? undefined} onClick={() => freeSession.onOpen(text.trim() || draft.title.trim())}>
        {t("workbench.launcher.freeSession")}
      </button>
      <span className={styles.footHint}>{t("workbench.ticket.createdInColumn", { label: columnLabel(status) })}</span>
      {error !== null && <ErrorMessage>{error}</ErrorMessage>}
      <AttachButton attachments={attachments} disabled={isPending} label={t("workbench.ticket.attach")} accept={undefined} />
      <Button variant="quiet" onClick={onClose}>
        {t("workbench.ticket.cancel")}
      </Button>
      {mode === "auto" && phase !== "proposed" ? (
        <Button variant="primary" disabled={text.trim() === "" || phase === "analysing"} onClick={analyse}>
          <SparkIcon />
          {t("workbench.ticket.analyse")}
        </Button>
      ) : (
        <>
          {(draft.type === "dev" || draft.type === "bug") && (
            <DevLaunchButton
              label={t(draft.type === "bug" ? "workbench.ticket.createLaunchFix" : "workbench.ticket.createLaunchDev")}
              icon={<PlayIcon />}
              size="md"
              disabled={isPending || attachments.isStoring || !isDraftValid(draft)}
              defaults={launchDefaults}
              checkoutBranch={checkoutBranch}
              summary={launchSummaryOf(draft.type, draft.title, agent)}
              orchestrator={{ devBlock: launchBlock, block: orchestratorBlock, project, subject: draft.title.trim() }}
              isTested={isTestQueueOn ? true : undefined}
              onLaunch={(choices, _place, launchMode, isTested) => create({ launch: true, research: false, choices, mode: launchMode, isTested })}
            />
          )}
          <Button variant="primary" disabled={isPending || attachments.isStoring || !isDraftValid(draft)} onClick={() => create({ launch: false, research: draft.type === "idea" && isDeep })}>
            {t(`workbench.ticket.create.${draft.type ?? "none"}` as MessageKey)}
          </Button>
        </>
      )}
    </div>
  );

  return (
    <Modal title={t("workbench.ticket.new")} closeLabel={t("workbench.ticket.cancel")} footer={footer} onClose={onClose}>
      <AttachmentDrop attachments={attachments}>
      <div className={styles.dialogBody}>
        <Segmented
          label={t("workbench.ticket.mode")}
          value={mode}
          onChange={(next) => (next === "manual" ? toManual(null) : (setMode("auto"), setPhase(suggestion === null ? "typing" : "proposed")))}
          options={[
            { value: "auto" as const, label: t("workbench.ticket.auto"), icon: <SparkIcon /> },
            { value: "manual" as const, label: t("workbench.ticket.manual") },
          ]}
        />
        {mode === "auto" && phase === "typing" && (
          <>
            <TextArea aria-label={t("workbench.ticket.rawLabel")} rows={5} value={text} maxLength={MULTI_MAX} placeholder={t("workbench.ticket.rawPlaceholder")} onChange={(event) => setText(event.target.value)} />
            <p className={styles.footHint}>{t("workbench.ticket.autoHint", { model: t(`workbench.ticket.model.${model}` as MessageKey) })}</p>
          </>
        )}
        {mode === "auto" && phase === "analysing" && (
          <>
            <p className={styles.raw}>{text}</p>
            <LoadingState>{t("workbench.ticket.analysing", { model: t(`workbench.ticket.model.${model}` as MessageKey) })}</LoadingState>
            <span>
              <Button size="sm" variant="quiet" onClick={() => toManual(null)}>
                {t("workbench.ticket.toManual")}
              </Button>
            </span>
          </>
        )}
        {mode === "auto" && phase === "proposed" && (
          <p className={styles.raw}>
            <b>{t("workbench.ticket.yourText")}</b> {text}{" "}
            <button type="button" className={styles.linkButton} onClick={() => setPhase("typing")}>
              {t("workbench.ticket.reanalyse")}
            </button>
          </p>
        )}
        {note !== null && <p className={styles.footHint}>{note}</p>}
        {isForm && <TicketForm draft={draft} onChange={setDraft} suggested={isAuto && suggestion !== null ? { type: suggestion.type, reason: suggestion.reason, keys } : null} disabled={isPending} />}
        {isForm && draft.type === "idea" && (
          <label className={styles.check}>
            <Checkbox checked={isDeep} onChange={(event) => setDeep(event.target.checked)} />
            {t("workbench.ticket.deepAtOnce")}
          </label>
        )}
      </div>
      </AttachmentDrop>
    </Modal>
  );
}
