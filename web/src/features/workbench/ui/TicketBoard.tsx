import { useState, type CSSProperties, type DragEvent, type MouseEvent } from "react";
import type { components } from "../../../api/schema.d.ts";
import { formatAge } from "../../../shared/lib/formatAge.ts";
import { t, tn, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import { toneOf } from "../../sessions/ui/sessionText.ts";
import { childSessionsOf, stateCounts } from "./ticketSessions.ts";
import { readStored, writeStored } from "../../../shared/lib/storage.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ContextMenu, DropdownItem } from "../../../shared/ui/Dropdown.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { ArchiveIcon, BackIcon, ChevronRightIcon, CopyIcon, OpenIcon, OrchestratorIcon, PlayIcon, PlusIcon, RobotIcon, SearchIcon, TrashIcon } from "../../../shared/ui/icons.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import {
  actionsOf,
  boardTemplate,
  columnOf,
  COLUMNS,
  deliveredCount,
  DONE_SHOWN,
  dueOf,
  FOLDED_COLUMNS_KEY,
  isAtWork,
  isHeld,
  isLaunchedFromCard,
  isOrchestrated,
  isQueued,
  isStalled,
  parseFoldedColumns,
  queuedReasonOf,
  testPresetOf,
  TICKET_TYPES,
  toggleColumn,
  typeCounts,
  type BoardFilter,
  type Card,
  type TicketStatus,
} from "./board.ts";
import { localDay } from "../../projects/ui/changelog.ts";
import { statusColor, statusLabel, statusOf } from "./workbenchView.ts";
import { testTagOf } from "./testQueue.ts";
import type { DevLaunch, DevLaunchDefaults } from "./devLaunch.ts";
import { DevLaunchButton } from "./DevLaunchButton.tsx";
import { DueTag, ReviewWaitTag, SizeBadge, TypeChip, TYPE_COLOR, TYPE_ICON } from "./TicketParts.tsx";
import { isDeliveredWithoutMerge } from "./ticketMove.ts";
import { passageOf, reviewWaitOf } from "./ticketSteps.ts";
import { StateLabel } from "../../sessions/ui/SessionBits.tsx";
import styles from "./Tickets.module.css";

type Session = components["schemas"]["SessionRow"];
const AGE_UNITS = { s: "s", min: "min", h: "h", d: "j" };
export const columnLabel = (status: TicketStatus) => t(`workbench.ticket.status.${status}` as MessageKey);
// `ticket` BR-15: why a stalled or held ticket waits, on its card and in its detail; null while it does not. BR-25: an
// orchestrator waiting on the person, its question (`sessions`: the export's, undefined while unread).
export function stallText(c: Card, sessions?: readonly Session[]): string | null {
  const ticket = c.ticket;
  if (ticket === null || ticket.stall === null || !isStalled(c)) return null;
  if (ticket.stall === "queued") {
    const reason = queuedReasonOf(ticket);
    return t(`workbench.ticket.queued.${reason.kind}`, reason.kind === "ticket" ? { id: reason.id } : reason.kind === "session" ? { name: reason.name } : {});
  }
  const question = ticket.stall === "orchestrator_waiting" ? sessions?.find((s) => s.id === ticket.sessionId)?.question : null;
  return question ?? t(`workbench.ticket.stall.${ticket.stall}`);
}

// FR-68: « {n} sous-sessions », then each state's count in its Sessions live colour, short (« 1 attend », in amber).
function ChildCounts({ children }: { children: readonly Session[] }) {
  if (children.length === 0) return null;
  return (
    <span className={styles.children}>
      <b>{tn("workbench.ticket.children", children.length)}</b>
      {stateCounts(children.map(toneOf)).map((s) => (
        <span key={s.tone} className={styles.childState} data-tone={s.tone}>
          <StatusDot tone={s.tone} />
          {s.count} {t(`workbench.ticket.childState.${s.tone}` as MessageKey)}
        </span>
      ))}
    </span>
  );
}

// `workbench` FR-42 to FR-45: the board, its filters and search, its columns (« Archivé » folded at the right, « Mergé »
// its newest three then « Voir plus »), a ticket's card dragged to any column, its move asked first (`ticket` BR-29). Below 640 px one
// column at a time, chosen in the status chips, « À trier » first. FR-56: « À trier » and « Mergé » fold into a strip.
export function TicketBoard({
  cards,
  shown,
  filter,
  onFilter,
  search,
  onSearch,
  selected,
  now,
  launchingKey,
  launchBlock,
  launchDefaults,
  checkoutBranch,
  isTestQueueOn,
  onOpenAgent,
  sessions,
  orchestratorBlock,
  projectName,
  onOpenSession,
  hasMoreDone,
  isMorePending,
  onMoreDone,
  archivedCount,
  onArchiveOpen,
  onArchiveDelivered,
  onSelect,
  onNew,
  onNewEntry,
  onMove,
  onLaunch,
  onDelete,
  onCopyId,
}: {
  // All the cards (for the counts), and those the filter and search keep.
  cards: readonly Card[];
  shown: readonly Card[];
  filter: BoardFilter;
  onFilter(filter: BoardFilter): void;
  search: string;
  onSearch(search: string): void;
  selected: string | null;
  now: number;
  launchingKey: string | null;
  // FR-44: no dev agent, its reason; both parts of the button disabled (FR-53).
  launchBlock: string | null;
  launchDefaults: DevLaunchDefaults | undefined;
  // `dev-agent` BR-12: the project's base branch, for « Sur le checkout ».
  checkoutBranch: string | undefined;
  // FR-84: the project's « File de test » (`settings` BR-41).
  isTestQueueOn: boolean;
  // `ticket` BR-15: opens the project's dev agent, which holds a ticket's work; none while it has no dev agent.
  onOpenAgent?: (() => void) | undefined;
  // FR-67, FR-68: the export's sessions (undefined while unread), why no orchestrator can start, the project's name, and
  // a session opened in Sessions live.
  sessions: readonly Session[] | undefined;
  orchestratorBlock: string | null;
  projectName: string;
  onOpenSession(id: string): void;
  // « Mergé »: more landed works to read.
  hasMoreDone: boolean;
  isMorePending: boolean;
  onMoreDone(): void;
  // `ticket` BR-26: the archived tickets' count while they are not read, null once read; their reading asked on unfolding.
  archivedCount: number | null;
  onArchiveOpen(): void;
  // FR-73: asks to archive every « Mergé » ticket.
  onArchiveDelivered(): void;
  onSelect(key: string): void;
  onNew(status: "new" | "accepted"): void;
  // FR-45: the phone's round button goes to the « Nouveau ticket » entry.
  onNewEntry(): void;
  onMove(card: Card, status: TicketStatus): void;
  // FR-84: `isTested`, « Passer par la file de test » once changed.
  onLaunch(card: Card, launch: DevLaunch | undefined, mode?: "orchestrator", isTested?: boolean): void;
  // FR-54: asks to delete a ticket's card, a work of its own having none.
  onDelete(card: Card): void;
  // FR-63: copies a ticket's « #n ».
  onCopyId(id: number): void;
}) {
  // FR-63: a ticket card's context menu, at the pointer, and the card that gets the focus back.
  const [menu, setMenu] = useState<{ id: number; x: number; y: number; card: HTMLElement } | null>(null);
  const openMenu = (id: number) => (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setMenu({ id, x: event.clientX, y: event.clientY, card: event.currentTarget });
  };
  const closeMenu = () => {
    // A refresh may have drawn the card again: the same one, found by its key.
    const card = menu?.card.isConnected ? menu.card : [...document.querySelectorAll<HTMLElement>("[data-card]")].find((c) => c.dataset.card === menu?.card.dataset.card);
    card?.focus({ preventScroll: true });
    setMenu(null);
  };
  const [isArchiveOpen, setArchiveOpen] = useState(false);
  // FR-56: « À trier » and « Mergé » folded by the person, remembered in this browser.
  const [foldedColumns, setFoldedColumns] = useState(() => parseFoldedColumns(readStored(FOLDED_COLUMNS_KEY)));
  const folded = new Set<TicketStatus>(isArchiveOpen ? foldedColumns : [...foldedColumns, "archived"]);
  const toggleFold = (status: TicketStatus) => {
    const next = toggleColumn(foldedColumns, status);
    setFoldedColumns(next);
    writeStored(FOLDED_COLUMNS_KEY, next);
  };
  const [isDoneOpen, setDoneOpen] = useState(false);
  const [phoneColumn, setPhoneColumn] = useState<TicketStatus>("new");
  const [dragOver, setDragOver] = useState<TicketStatus | null>(null);
  const today = localDay(now);
  const counts = typeCounts(cards, today);
  const delivered = deliveredCount(cards);
  const countOf = (status: TicketStatus, cardsOfColumn: readonly Card[]) => (status === "archived" && archivedCount !== null ? archivedCount : cardsOfColumn.length);

  const drop = (status: TicketStatus) => (event: DragEvent) => {
    event.preventDefault();
    setDragOver(null);
    const card = shown.find((c) => c.key === event.dataTransfer.getData("text/plain"));
    if (card !== undefined && card.status !== status) onMove(card, status);
  };
  const dropProps = (status: TicketStatus) => ({
    onDragOver: (event: DragEvent) => {
      if (event.dataTransfer.types.includes("text/plain")) {
        event.preventDefault();
        setDragOver(status);
      }
    },
    onDragLeave: () => setDragOver(null),
    onDrop: drop(status),
  });

  const card = (c: Card) => {
    const isDraggable = c.ticket !== null;
    const entryStatus = c.entry === null ? null : statusOf(c.entry);
    // FR-42: its place in « File de test » in the place of « Prêt ».
    const place = c.entry === null ? null : testTagOf(c.entry);
    const isCardStalled = isStalled(c);
    const isCardHeld = isHeld(c);
    const reason = stallText(c, sessions);
    // FR-42: its session's state badge while in « Cadrage » or « Construction », once the export lists it.
    const session = c.ticket?.sessionId == null ? undefined : sessions?.find((s) => s.id === c.ticket?.sessionId);
    const due = dueOf(c, today);
    const passage = c.ticket === null ? null : passageOf(c.ticket);
    // FR-76: a review waiting on the person, its « Relire » opening its session's review.
    const reviewWait = c.ticket === null ? null : reviewWaitOf(c.ticket);
    const reread = reviewWait !== null && c.ticket?.sessionId != null;
    // FR-68: an orchestrator's ticket follows its orchestrator and its children.
    const orchestrated = isOrchestrated(c.ticket);
    const actions = orchestrated ? actionsOf(c) : [];
    const children = orchestrated && c.ticket !== null && sessions !== undefined ? childSessionsOf(c.ticket, sessions) : [];
    const launch = isLaunchedFromCard(c);
    const openAgent = !orchestrated && isCardStalled ? onOpenAgent : undefined;
    return (
      <div key={c.key} className={styles.cardBox}>
        <button
          type="button"
          className={styles.card}
          style={{ "--t": TYPE_COLOR[c.type] } as CSSProperties}
          data-done={c.status === "done" || undefined}
          data-card={c.key}
          aria-pressed={c.key === selected}
          draggable={isDraggable}
          onDragStart={(event) => event.dataTransfer.setData("text/plain", c.key)}
          onClick={() => onSelect(c.key)}
          onContextMenu={c.number === null ? undefined : openMenu(c.number)}
        >
          <span className={styles.cardTop}>
            <TypeChip type={c.type} />
            <span className={styles.cardId}>{c.number === null ? t("workbench.ticket.origin.session") : `#${String(c.number)}`}</span>
            {c.status !== "done" && <span className={styles.age}>{formatAge(now - new Date(c.at).getTime(), AGE_UNITS)}</span>}
          </span>
          <span className={styles.cardTitle}>{c.title}</span>
          <span className={styles.cardMeta}>
            {isCardStalled && c.ticket?.stall && (
              <span className={styles.tag} style={{ "--c": isQueued(c) ? "var(--text-muted)" : isCardHeld ? "var(--warn)" : statusColor("failed") } as CSSProperties}>
                {isCardHeld ? t(`workbench.ticket.held.${c.ticket.stall}` as MessageKey) : t("workbench.ticket.stalled")}
              </span>
            )}
            {c.ticket !== null && <ReviewWaitTag ticket={c.ticket} />}
            {isAtWork(c.status) && !isCardStalled && !orchestrated && session !== undefined && reviewWait === null && (
              <span className={styles.sessionAt}>
                <StateLabel session={session} />
                {c.ticket?.handedAt && <span className={styles.age}>{formatAge(now - new Date(c.ticket.handedAt).getTime(), AGE_UNITS)}</span>}
              </span>
            )}
            {isAtWork(c.status) && !isCardStalled && (orchestrated || session === undefined) && (
              <span className={styles.agentAt} data-orchestrator={orchestrated || undefined}>
                <span className={styles.pulse} />
                {orchestrated ? <OrchestratorIcon /> : <RobotIcon />}
                {orchestrated && c.ticket?.handedAt
                  ? t("workbench.ticket.orchestratorAt", { age: formatAge(now - new Date(c.ticket.handedAt).getTime(), AGE_UNITS) })
                  : c.ticket?.handedAt
                    ? t("workbench.ticket.atWorkFor", { age: formatAge(now - new Date(c.ticket.handedAt).getTime(), AGE_UNITS) })
                    : t("workbench.ticket.atWork")}
              </span>
            )}
            {/* `session` BR-92: « {n}e passage », once back from « Review ». */}
            {passage !== null && (
              <span className={styles.tag} style={{ "--c": "var(--text-muted)" } as CSSProperties}>
                {t("workbench.ticket.passage", { n: passage })}
              </span>
            )}
            {entryStatus !== null && c.status === "review" && (
              <>
                <span className={styles.tag} style={{ "--c": place?.color ?? statusColor(entryStatus) } as CSSProperties}>
                  {place?.label ?? statusLabel(entryStatus)}
                </span>
                <code>{c.entry?.worktree}</code>
              </>
            )}
            {c.ticket !== null && isDeliveredWithoutMerge(c.ticket) && <span className={styles.tag} style={{ "--c": "var(--text-muted)" } as CSSProperties}>{t("workbench.ticket.deliveredWithoutMerge")}</span>}
            {c.landed !== null && c.status === "done" && (
              <>
                {c.landed.version !== null && <span>{t("workbench.landed.version", { version: c.landed.version })}</span>}
                {c.landed.date !== null && <span>{formatAge(now - new Date(c.landed.date).getTime(), AGE_UNITS)}</span>}
              </>
            )}
            {due !== null && <DueTag due={due} />}
            {c.type === "dev" && c.ticket?.estimate && c.status !== "done" && c.status !== "review" && <SizeBadge {...c.ticket.estimate} isEstimating={c.ticket.isEstimating} />}
            {c.ticket?.fields.scope !== undefined && <span>{c.ticket.fields.scope}</span>}
            {c.ticket?.fields.where !== undefined && <span>{c.ticket.fields.where}</span>}
          </span>
          {reason !== null && <span className={styles.stallReason}>{reason}</span>}
          {isAtWork(c.status) && <ChildCounts children={children} />}
        </button>
        {c.ticket !== null && (
          <span className={styles.cardDelete}>
            <IconButton label={t("workbench.ticket.delete.cardLabel", { id: c.ticket.id })} onClick={() => onDelete(c)}>
              <TrashIcon />
            </IconButton>
          </span>
        )}
        {(launch || reread || openAgent !== undefined || actions.includes("openOrchestrator")) && (
          <span className={styles.cardActions}>
            {reread && (
              <Button size="sm" onClick={() => onOpenSession(c.ticket?.sessionId ?? "")}>
                {t("workbench.ticket.reread")}
              </Button>
            )}
            {launch && (
              <DevLaunchButton
              label={t(c.type === "bug" ? (isCardStalled ? "workbench.ticket.relaunchFix" : "workbench.ticket.launchFix") : isCardStalled ? "workbench.ticket.relaunchDev" : "workbench.ticket.launchDev")}
              align="start"
              disabled={launchingKey !== null}
              defaults={launchDefaults}
              checkoutBranch={checkoutBranch}
              summary={t("workbench.devLaunch.toAgent", { subject: c.number === null ? c.title : `#${String(c.number)} ${c.title}` })}
              orchestrator={{ devBlock: launchBlock, block: orchestratorBlock, project: projectName, subject: c.number === null ? c.title : `#${String(c.number)} ${c.title}` }}
              isTested={testPresetOf(c.ticket, isTestQueueOn)}
              onLaunch={(launch, _place, mode, isTested) => onLaunch(c, launch, mode, isTested)}
              />
            )}
            {actions.includes("relaunchOrchestrator") && (
              <Button size="sm" disabled={launchingKey !== null || orchestratorBlock !== null} title={orchestratorBlock ?? undefined} onClick={() => onLaunch(c, undefined, "orchestrator")}>
                <PlayIcon />
                {t("workbench.ticket.action.relaunchOrchestrator")}
              </Button>
            )}
            {actions.includes("openOrchestrator") && c.ticket?.sessionId != null && (
              <Button size="sm" variant="quiet" onClick={() => onOpenSession(c.ticket?.sessionId ?? "")}>
                <OpenIcon />
                {t("workbench.ticket.action.openOrchestrator")}
              </Button>
            )}
            {openAgent !== undefined && (
              <Button size="sm" onClick={openAgent}>
                <RobotIcon />
                {t("workbench.ticket.action.openAgent")}
              </Button>
            )}
          </span>
        )}
      </div>
    );
  };

  const column = (status: TicketStatus) => {
    const all = columnOf(shown, status);
    const list = status === "done" && !isDoneOpen ? all.slice(0, DONE_SHOWN) : all;
    const isFolded = folded.has(status);
    const unfoldLabel = status === "archived" ? t("workbench.ticket.unfoldArchive") : t("workbench.ticket.unfold", { label: columnLabel(status) });
    const foldLabel = t("workbench.ticket.fold", { label: columnLabel(status) });
    // A folded column shows its strip; its section stays for the phone's chips (FR-45), hidden on a wide screen.
    const strip = isFolded && (
      <button
        key={`${status}-strip`}
        type="button"
        className={styles.folded}
        title={unfoldLabel}
        onClick={() => {
          if (status !== "archived") return toggleFold(status);
          setArchiveOpen(true);
          onArchiveOpen();
        }}
        {...dropProps(status)}
        data-over={dragOver === status || undefined}
      >
        {status === "archived" ? <ArchiveIcon /> : <ChevronRightIcon />}
        <span className={styles.vertical}>{t("workbench.ticket.columnCount", { label: columnLabel(status), count: countOf(status, all) })}</span>
      </button>
    );
    return [
      strip,
      <section
        key={status}
        className={styles.column}
        aria-label={columnLabel(status)}
        data-folded={isFolded || undefined}
        data-phone-active={phoneColumn === status || undefined}
        data-over={dragOver === status || undefined}
        {...dropProps(status)}
      >
        <header className={styles.columnHead}>
          {columnLabel(status)}
          <span className={styles.count}>{countOf(status, all)}</span>
          {(status === "new" || status === "accepted") && (
            <button type="button" className={styles.add} title={t("workbench.ticket.newIn", { label: columnLabel(status) })} aria-label={t("workbench.ticket.newIn", { label: columnLabel(status) })} onClick={() => onNew(status)}>
              <PlusIcon />
            </button>
          )}
          {status === "done" && delivered > 0 && (
            <button type="button" className={styles.add} title={t("workbench.ticket.archiveDelivered.label")} aria-label={t("workbench.ticket.archiveDelivered.label")} onClick={onArchiveDelivered}>
              <ArchiveIcon />
            </button>
          )}
          {(status === "new" || status === "done") && (
            <button type="button" className={styles.add} title={foldLabel} aria-label={foldLabel} onClick={() => toggleFold(status)}>
              <BackIcon />
            </button>
          )}
          {status === "archived" && (
            <button type="button" className={styles.add} title={t("workbench.ticket.foldArchive")} aria-label={t("workbench.ticket.foldArchive")} onClick={() => setArchiveOpen(false)}>
              <ArchiveIcon />
            </button>
          )}
        </header>
        {list.length === 0 && <p className={styles.columnEmpty}>{t("workbench.ticket.columnEmpty")}</p>}
        {list.map(card)}
        {status === "done" && ((!isDoneOpen && all.length > DONE_SHOWN) || hasMoreDone) && (
          <button
            type="button"
            className={styles.more}
            disabled={isMorePending}
            onClick={() => {
              // The cards already read first, then the next landed works.
              if (isDoneOpen || all.length <= DONE_SHOWN) onMoreDone();
              setDoneOpen(true);
            }}
          >
            {!isDoneOpen && all.length > DONE_SHOWN ? t("workbench.ticket.moreDone", { count: all.length - DONE_SHOWN }) : t("workbench.landed.more")}
          </button>
        )}
      </section>,
    ];
  };

  return (
    <div className={styles.boardBox}>
      <div className={styles.toolbar}>
        <div className={styles.filters} role="group" aria-label={t("workbench.ticket.filters")}>
          {(["all", ...TICKET_TYPES] as const).map((type) => (
            <button key={type} type="button" className={styles.filter} style={type === "all" ? undefined : ({ "--t": TYPE_COLOR[type] } as CSSProperties)} aria-pressed={filter === type} onClick={() => onFilter(type)}>
              {type !== "all" && TYPE_ICON[type]}
              {t(`workbench.ticket.filter.${type}` as MessageKey)}
              <span className={styles.count}>{counts[type]}</span>
            </button>
          ))}
          {/* FR-62: the overdue tickets of every column, beside the types. */}
          <button type="button" className={styles.filter} style={{ "--t": "var(--danger)" } as CSSProperties} aria-pressed={filter === "overdue"} onClick={() => onFilter("overdue")}>
            {t("workbench.ticket.filter.overdue")}
            <span className={styles.count}>{counts.overdue}</span>
          </button>
        </div>
        <label className={styles.search}>
          <SearchIcon />
          <TextInput aria-label={t("workbench.ticket.search")} placeholder={t("workbench.ticket.search")} value={search} onChange={(event) => onSearch(event.target.value)} />
        </label>
      </div>
      <div className={styles.phoneTabs} role="group" aria-label={t("workbench.ticket.columns")}>
        {COLUMNS.map((status) => (
          <button
            key={status}
            type="button"
            className={styles.phoneTab}
            aria-pressed={phoneColumn === status}
            onClick={() => {
              setPhoneColumn(status);
              if (status === "archived") onArchiveOpen();
            }}
          >
            {t("workbench.ticket.columnCount", { label: columnLabel(status), count: countOf(status, columnOf(shown, status)) })}
          </button>
        ))}
      </div>
      <div className={styles.board} style={{ gridTemplateColumns: boardTemplate(folded) }}>
        {COLUMNS.map(column)}
      </div>
      <button type="button" className={styles.fab} aria-label={t("workbench.ticket.new")} title={t("workbench.ticket.new")} onClick={onNewEntry}>
        <PlusIcon />
      </button>
      {menu && (
        <ContextMenu x={menu.x} y={menu.y} closeLabel={t("workbench.ticket.menuClose")} panelLabel={t("workbench.ticket.menu", { id: menu.id })} onClose={closeMenu}>
          <DropdownItem
            icon={<CopyIcon />}
            label={t("workbench.ticket.copyId")}
            hint={`#${String(menu.id)}`}
            onSelect={() => {
              closeMenu();
              onCopyId(menu.id);
            }}
          />
        </ContextMenu>
      )}
    </div>
  );
}
