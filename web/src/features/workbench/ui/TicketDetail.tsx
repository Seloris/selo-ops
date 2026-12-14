import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { components } from "../../../api/schema.d.ts";
import { formatAge } from "../../../shared/lib/formatAge.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Dropdown, DropdownItem } from "../../../shared/ui/Dropdown.tsx";
import { ArchiveIcon, CheckIcon, CloseIcon, OpenIcon, PlayIcon, RenameIcon, RobotIcon, SearchIcon, TrashIcon, UnarchiveIcon } from "../../../shared/ui/icons.tsx";
import { actionsOf, dueOf, isOrchestrated, isStalled, COLUMNS, FIELDS_OF, MULTILINE, SETTABLE_COLUMNS, type Card, type SettableStatus, type TicketAction, type TicketStatus } from "./board.ts";
import { reviewText, workReviewOf } from "../../sessions/ui/track.ts";
import { WorkTrack } from "../../sessions/ui/WorkTrack.tsx";
import { useIsSmall } from "../../sessions/ui/SessionDetail.tsx";
import type { DevLaunch, DevLaunchDefaults } from "./devLaunch.ts";
import { DevLaunchButton } from "./DevLaunchButton.tsx";
import { columnLabel, stallText } from "./TicketBoard.tsx";
import { editedFieldsOf, isDraftValid, TicketForm, type TicketDraft } from "./TicketForm.tsx";
import type { UploadAttachment } from "../../sessions/ui/useAttachments.ts";
import { TicketFiles } from "./TicketFiles.tsx";
import { intakeTokensText } from "./ticketTokens.ts";
import { DueTag, dueDateText, EffortPill, SizeBadge, TicketSessions, TypeChip, typeLabel } from "./TicketParts.tsx";
import { localDay } from "../../projects/ui/changelog.ts";
import { groupedLinks, linksOf } from "./ticketSessions.ts";
import { SIZES, sizeTint, type TodoSize } from "./todoView.ts";
import styles from "./Tickets.module.css";

type Session = components["schemas"]["SessionRow"];
const AGE_UNITS = { s: "s", min: "min", h: "h", d: "j" };
const sessionLink = (id: string) => `/?session=${encodeURIComponent(id)}`;

const ACTION_ICONS: Record<TicketAction, ReactNode> = {
  accept: <CheckIcon />,
  acceptDev: <CheckIcon />,
  launchDev: <PlayIcon />,
  launchFix: <PlayIcon />,
  openAgent: <RobotIcon />,
  openOrchestrator: <OpenIcon />,
  relaunchOrchestrator: <PlayIcon />,
  research: <SearchIcon />,
  archive: <ArchiveIcon />,
  restore: <UnarchiveIcon />,
};

// `workbench` FR-48, FR-49, FR-52: one detail for the three types: its head (type, number, status menu, title), its
// sessions, its work's track and branches, the actions of its status, its fiche, then its links and its history; a card of its
// own (`ticket` BR-08) its head alone; `pr` the PR's own detail below (FR-03, FR-27).
export function TicketDetail({
  card,
  now,
  launchBlock,
  launchDefaults,
  checkoutBranch,
  orchestratorBlock,
  projectName,
  isPending,
  pr,
  sessions,
  onClose,
  onAction,
  onStatus,
  onSave,
  onSize,
  onDelete,
  onUpload,
  onSetFiles,
  onFiles,
}: {
  card: Card;
  // The files of its landed work, in the explorer, while they are read.
  onFiles?: (() => void) | undefined;
  // FR-52: the export's sessions, undefined while not read.
  sessions: readonly Session[] | undefined;
  now: number;
  // Why « Lancer un dev » or « Lancer la correction » cannot go (no dev agent).
  launchBlock: string | null;
  launchDefaults: DevLaunchDefaults | undefined;
  // `dev-agent` BR-12: the project's base branch, for « Sur le checkout ».
  checkoutBranch: string | undefined;
  // FR-67: why no orchestrator can start (`sessions-live` FR-60), and the project's name.
  orchestratorBlock: string | null;
  projectName: string;
  isPending: boolean;
  pr: ReactNode;
  onClose(): void;
  // FR-53: a launch's choices, undefined for the defaults and for every other action; FR-67: `mode`, to an orchestrator.
  onAction(action: TicketAction, launch?: DevLaunch, mode?: "orchestrator"): void;
  onStatus(status: SettableStatus): void;
  onSave(draft: TicketDraft, onDone: () => void): void;
  onSize(size: TodoSize): void;
  // FR-54: asks to delete the ticket.
  onDelete(): void;
  // FR-55: stores one file; sets the ticket's whole list of files.
  onUpload: UploadAttachment;
  onSetFiles(ids: string[]): Promise<boolean>;
}) {
  const [isStatusOpen, setStatusOpen] = useState(false);
  const [draft, setDraft] = useState<TicketDraft | null>(null);
  const ticket = card.ticket;
  // FR-48: the session holding its work, once the export lists it.
  const workId = card.reviewSessionId ?? ticket?.sessionId ?? card.entry?.sessionId ?? null;
  const work = workId === null ? undefined : sessions?.find((s) => s.id === workId);
  const isSmall = useIsSmall();
  const age = (iso: string) => formatAge(now - new Date(iso).getTime(), AGE_UNITS);
  const isLaunch = (a: TicketAction) => a === "launchDev" || a === "launchFix";
  const intakeTokens = intakeTokensText(ticket?.intakeTokens);
  const due = dueOf(card, localDay(now));
  const sessionLinks = ticket === null ? [] : groupedLinks(ticket, linksOf(ticket));
  const orchestrators = new Set(sessionLinks.filter((l) => l.isOrchestrator).map((l) => l.sessionId));
  // The mockup's delivered ticket: why its work needed no review, from the review that said so.
  const workReview = work === undefined ? null : workReviewOf(work);
  const noReviewWhy = workReview?.kind === "none" ? workReview.reason : null;

  return (
    <article className={styles.detail}>
      <div className={styles.detailTop}>
        <Button size="sm" variant="quiet" onClick={onClose}>
          <CloseIcon />
          {t("workbench.ticket.closeDetail")}
        </Button>
        {ticket !== null && draft === null && (
          <span className={styles.detailTools}>
            <Button size="sm" variant="quiet" onClick={() => setDraft({ type: ticket.type, title: ticket.title, fields: ticket.fields, dueDate: ticket.dueDate ?? "" })}>
              <RenameIcon />
              {t("workbench.ticket.edit")}
            </Button>
            <Button size="sm" variant="quiet" disabled={isPending} onClick={onDelete}>
              <TrashIcon />
              {t("workbench.ticket.delete.button")}
            </Button>
          </span>
        )}
      </div>
      <header className={styles.detailHead}>
        <div className={styles.cardTop}>
          <TypeChip type={card.type} isBig />
          <span className={styles.cardId}>{card.number === null ? t("workbench.ticket.origin.session") : `#${String(card.number)}`}</span>
          {ticket !== null ? (
            <Dropdown
              trigger={columnLabel(card.status)}
              size="sm"
              isOpen={isStatusOpen}
              onToggle={() => setStatusOpen(!isStatusOpen)}
              onClose={() => setStatusOpen(false)}
              closeLabel={t("workbench.ticket.statusClose")}
              panelLabel={t("workbench.ticket.statusMenu")}
              triggerLabel={t("workbench.ticket.statusMenu")}
            >
              {SETTABLE_COLUMNS.map((status) => (
                <DropdownItem
                  key={status}
                  icon={status === card.status ? <CheckIcon /> : null}
                  label={columnLabel(status)}
                  disabled={isPending || status === card.status}
                  onSelect={() => {
                    setStatusOpen(false);
                    onStatus(status);
                  }}
                />
              ))}
            </Dropdown>
          ) : (
            <span className={styles.statusPlain}>{columnLabel(card.status)}</span>
          )}
        </div>
        <h2 className={styles.detailTitle}>{card.title}</h2>
        {ticket !== null && (
          <p className={styles.detailMeta}>
            {t("workbench.ticket.created", { age: age(ticket.createdAt) })} · {t(`workbench.ticket.intake.${ticket.source?.kind ?? ticket.intake}` as MessageKey)}
            {ticket.isStatusManual && ` · ${t("workbench.ticket.manualStatus")}`}
            {isOrchestrated(ticket) && ticket.handedAt !== null && ` · ${t("workbench.ticket.orchestratorHanded", { age: age(ticket.handedAt) })}`}
          </p>
        )}
      </header>
      {ticket !== null && <TicketSessions links={sessionLinks}sessions={sessions} linkOf={sessionLink} />}
      {/* FR-48: its work's track and branches; while « En review », its reason, the review and the session a click away. */}
      {work !== undefined && card.status !== "archived" && <WorkTrack session={work} isPhone={isSmall} />}
      {card.status === "in_review" && card.review !== null && <p className={styles.reviewLine}>{reviewText(card.review)}</p>}
      {card.status === "done" && noReviewWhy !== null && <p className={styles.detailMeta}>{t("workbench.ticket.noReviewWhy", { reason: noReviewWhy })}</p>}
      {(work !== undefined || onFiles !== undefined) && (
        <div className={styles.detailActions}>
          {card.status === "in_review" && work !== undefined && (
            <Link className={styles.link} to={sessionLink(work.id)}>
              {t("workbench.ticket.reviewOpen")}
            </Link>
          )}
          {work !== undefined && (
            <Link className={styles.link} to={sessionLink(work.id)}>
              {t("workbench.ticket.sessionOpen")}
            </Link>
          )}
          {onFiles !== undefined && (
            <Button size="sm" variant="quiet" onClick={onFiles}>
              {t("workbench.ticket.filesOpen")}
            </Button>
          )}
        </div>
      )}
      {stallText(card, now, sessions) !== null && draft === null && <p className={styles.detailMeta}>{stallText(card, now, sessions)}</p>}
      {ticket !== null && draft === null && (
        <div className={styles.detailActions}>
          {actionsOf(card).map((action) =>
            isLaunch(action) ? (
              <DevLaunchButton
                key={action}
                label={isStalled(card) ? t(action === "launchFix" ? "workbench.ticket.relaunchFix" : "workbench.ticket.relaunchDev") : t(`workbench.ticket.action.${action}` as MessageKey)}
                icon={ACTION_ICONS[action]}
                disabled={isPending}
                defaults={launchDefaults}
                checkoutBranch={checkoutBranch}
                summary={t("workbench.devLaunch.toAgent", { subject: card.number === null ? card.title : `#${String(card.number)} ${card.title}` })}
                orchestrator={{ devBlock: launchBlock, block: orchestratorBlock, project: projectName, subject: card.number === null ? card.title : `#${String(card.number)} ${card.title}` }}
                onLaunch={(launch, _place, mode) => onAction(action, launch, mode)}
              />
            ) : (
            <Button
              key={action}
              size="sm"
              variant={action === "accept" || action === "acceptDev" ? "primary" : action === "archive" || action === "openOrchestrator" ? "quiet" : undefined}
              disabled={isPending || (action === "relaunchOrchestrator" && orchestratorBlock !== null)}
              title={action === "research" ? t("workbench.ticket.researchHint") : action === "relaunchOrchestrator" ? (orchestratorBlock ?? undefined) : undefined}
              onClick={() => onAction(action)}
            >
              {ACTION_ICONS[action]}
              {t(`workbench.ticket.action.${action}` as MessageKey)}
            </Button>
            ),
          )}
        </div>
      )}
      {ticket !== null && draft !== null && (
        <section className={styles.section}>
          <TicketForm draft={draft} onChange={setDraft} suggested={null} disabled={isPending} />
          <div className={styles.detailActions}>
            <Button size="sm" variant="quiet" onClick={() => setDraft(null)}>
              {t("workbench.ticket.cancel")}
            </Button>
            <Button size="sm" variant="primary" disabled={isPending || !isDraftValid(draft)} onClick={() => onSave({ ...draft, fields: editedFieldsOf(draft) }, () => setDraft(null))}>
              {t("workbench.ticket.save")}
            </Button>
          </div>
        </section>
      )}
      {ticket !== null && draft === null && (
        <section className={styles.section}>
          <h3 className={styles.sectionHead}>
            <TypeChip type={ticket.type} />
            {t("workbench.ticket.fiche")}
          </h3>
          {FIELDS_OF[ticket.type].map((key) => (
            <div key={key} className={styles.fact}>
              <span className={styles.label}>{t(`workbench.ticket.field.${key}` as MessageKey)}</span>
              {ticket.fields[key] ? (
                <p className={MULTILINE.has(key) ? styles.factBox : styles.factValue}>{ticket.fields[key]}</p>
              ) : (
                <p className={styles.muted}>{t("workbench.ticket.none")}</p>
              )}
            </div>
          ))}
          {/* FR-62: the due date, « En retard » or today's beside it. */}
          <div className={styles.fact}>
            <span className={styles.label}>{t("workbench.ticket.field.dueDate")}</span>
            {due === null ? (
              <p className={styles.muted}>{t("workbench.ticket.none")}</p>
            ) : (
              <p className={styles.factValue}>
                {dueDateText(due.date)} {(due.kind === "overdue" || due.kind === "today") && <DueTag due={due} />}
              </p>
            )}
          </div>
          {ticket.type === "dev" && (
            <div className={styles.fact}>
              <span className={styles.label}>{t("workbench.ticket.size")}</span>
              <div className={styles.sizes}>
                <SizeBadge size={ticket.estimate?.size ?? null} weeklyPercent={ticket.estimate?.weeklyPercent ?? null} fiveHourPercent={ticket.estimate?.fiveHourPercent ?? null} duration={ticket.estimate?.duration ?? null} isEstimating={ticket.isEstimating} />
                {SIZES.map((size) => (
                  <Button key={size} size="sm" variant={ticket.estimate?.size === size && ticket.estimate.isSizeChosen ? "primary" : "quiet"} disabled={isPending} onClick={() => onSize(size)}>
                    <EffortPill tint={sizeTint(size)} isStrong>
                      {size}
                    </EffortPill>
                  </Button>
                ))}
              </div>
            </div>
          )}
          {ticket.type === "idea" && (
            <div className={styles.deep}>
              <span className={styles.deepHead}>
                <SearchIcon />
                {t("workbench.ticket.deepTitle")}
              </span>
              {ticket.researchSessionId === null ? (
                <p className={styles.muted}>{t("workbench.ticket.deepNone")}</p>
              ) : (
                <Link className={styles.link} to={sessionLink(ticket.researchSessionId)}>
                  {t("workbench.ticket.deepSession")}
                </Link>
              )}
            </div>
          )}
        </section>
      )}
      {ticket !== null && <TicketFiles files={ticket.attachments ?? []} onUpload={onUpload} onSet={onSetFiles} />}
      {ticket !== null && (
        <section className={styles.section}>
          <h3 className={styles.sectionHead}>{t("workbench.ticket.links")}</h3>
          <dl className={styles.facts}>
            {ticket.rawText !== null && (
              <>
                <dt>{t("workbench.ticket.rawText")}</dt>
                <dd>« {ticket.rawText} »</dd>
              </>
            )}
            {ticket.reportedSessionId != null && (
              <>
                <dt>{t("workbench.ticket.reported")}</dt>
                <dd>
                  <Link className={styles.link} to={sessionLink(ticket.reportedSessionId)}>
                    {t("workbench.detail.session")}
                  </Link>
                  {ticket.reportedProject != null && ` · ${ticket.reportedProject}`}
                </dd>
              </>
            )}
            <dt>{t("workbench.ticket.pr")}</dt>
            <dd>{card.entry !== null ? <code>{card.entry.worktree}</code> : card.landed !== null ? <code>{card.landed.sha.slice(0, 7)}</code> : <span className={styles.muted}>{t("workbench.ticket.noPr")}</span>}</dd>
          </dl>
        </section>
      )}
      {pr}
      {ticket !== null && (
        <section className={styles.section}>
          <h3 className={styles.sectionHead}>{t("workbench.ticket.history")}</h3>
          <ul className={styles.history}>
            {[...ticket.history].reverse().map((h, index) => (
              <li key={`${h.at}-${String(index)}`}>
                <b>{eventLabel(h, orchestrators)}</b>
                {/* `ticket` BR-16: an edit a research made, its session a click away. */}
                {h.kind === "edited" && h.from === "research" && h.to !== null ? (
                  <Link className={styles.link} to={sessionLink(h.to)}>
                    {t("workbench.ticket.editedByResearch")}
                  </Link>
                ) : (
                  <span>{historyText(h)}</span>
                )}
                <span className={styles.when}>{age(h.at)}</span>
              </li>
            ))}
          </ul>
          {intakeTokens !== null && (
            <p className={styles.muted} title={intakeTokens.hint}>
              {intakeTokens.label}
            </p>
          )}
        </section>
      )}
    </article>
  );
}

// `ticket` BR-12: the research errors worded; any other one shows as its code.
const RESEARCH_ERRORS: ReadonlySet<string> = new Set(["timeout", "malformed", "agent-stopped"]);

// FR-49: the history's words: a status or a type by its label, an idea made a dev on its own with why (`ticket` BR-17).
// `ticket` BR-24: an orchestrator's launch, its own session and its children worded as such (`orchestrators`: the ticket's).
function eventLabel(h: { kind: string; from: string | null; to: string | null; mode?: "orchestrator" }, orchestrators: ReadonlySet<string>): string {
  if (h.kind === "launched" && h.mode === "orchestrator") return t("workbench.ticket.event.launchedOrchestrator");
  if (h.kind === "session" && h.from !== null) return t("workbench.ticket.event.child");
  if (h.kind === "session" && h.to !== null && orchestrators.has(h.to)) return t("workbench.ticket.event.orchestrator");
  return t(`workbench.ticket.event.${h.kind}` as MessageKey);
}

function historyText(h: { kind: string; from: string | null; to: string | null; reason?: "launched" | "accepted" }): string {
  const label = (v: string | null) => (v === null ? "" : h.kind === "type" ? typeLabel(v as Card["type"]) : (COLUMNS as readonly string[]).includes(v) ? columnLabel(v as TicketStatus) : v.slice(0, 12));
  if (h.kind === "type" && h.reason !== undefined) return `${label(h.from)} → ${label(h.to)} · ${t(`workbench.ticket.typeReason.${h.reason}`)}`;
  if (h.kind === "type" || h.kind === "status" || h.kind === "launched") return h.from === null ? label(h.to) : `${label(h.from)} → ${label(h.to)}`;
  if (h.kind === "created") return t("workbench.ticket.createdIn", { status: label(h.to) });
  // `ticket` BR-12: a bug research that failed or answered out of shape, its error worded.
  if (h.kind === "research_failed") return h.to !== null && RESEARCH_ERRORS.has(h.to) ? t(`workbench.ticket.researchError.${h.to}` as MessageKey) : (h.to ?? "");
  return "";
}
