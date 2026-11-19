import { Fragment, useState, type CSSProperties, type MouseEvent } from "react";
import type { SessionFlags } from "../data/useSessionFlags.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { PinIcon, NoteIcon, OpenIcon, PromptIcon, TreeIcon } from "../../../shared/ui/icons.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import { agentOf, isAlwaysPinned, isLaunch, isOpen, isTodo, queuedAfter, treeGuides, worktreeOf, type Agent, type QueuedSession, type Session, type TreeGuide, type TreeNode } from "../data/sessionView.ts";
import { AgentButtons, agentHint, AgentIcon, AgentStateLabel, agentStateText, type AgentActions } from "./AgentControls.tsx";
import type { MonitorBugs } from "../../bugs/ui/bugView.ts";
import { AgeLabel, AgentMark, AwaitedIcon, BugCountChip, FilesCount, LandedVersion, ModelTag, OriginTag, PickMark, PluginWarning, QueuedLabel, StateLabel } from "./SessionBits.tsx";
import type { LaunchPlace } from "./launchChoice.ts";
import { laneColor, requestText, rowContext, titleText, stateLabel, toneOf, workLabel } from "./sessionText.ts";
import { PinButton } from "./PinControls.tsx";
import { FoldButton } from "./SubSessions.tsx";
import { NextButton } from "./NextAction.tsx";
import { exactTokens, formatTokens, totalTokens } from "./usage.ts";
import { TokenCount } from "./UsageParts.tsx";
import { countdownText, timeLeft } from "./waits.ts";
import styles from "./SessionList.module.css";

export interface SessionActions {
  onOpen: (id: string) => void;
  onResume: (session: Session) => void;
  onToggleNext: (id: string) => void;
  // `command`: one of the detail's next steps (sessions-live FR-48), else the next action.
  onCopyNext: (session: Session, command?: string) => void;
  // sessions-live FR-66: launches an « Action suivante », the same `command`, in `place` (else the default choice);
  // absent while the CLI mode is off.
  onStartNext?: (session: Session, command?: string, place?: LaunchPlace) => void;
  // sessions-live FR-64: « Arrêter », on a CLI session.
  onStop: (session: Session) => void;
  onArchive: (session: Session) => void;
  onUnarchive: (id: string) => void;
  // The session whose stop or archive runs: its « Arrêter » and « Archiver » wait for it (a stop takes up to 30 s).
  busyId: string | null;
  onEditNote: (session: Session) => void;
  // sessions-live FR-87, FR-88: « Renommer », and the copies of « Plus d'actions ».
  onRename: (session: Session) => void;
  onCopyResume: (session: Session) => void;
  onCopyId: (session: Session) => void;
  // sessions-live FR-42: the pins, kept by Selo Ops.
  flags: SessionFlags;
  // sessions-live FR-100: the bug monitor's session and its open bugs, null at 0; its chip opens « Bugs ».
  monitorBugs: MonitorBugs | null;
  onOpenBugs: () => void;
  // sessions-live FR-103: the agents' switch and reset, on their rows.
  agents: AgentActions;
  // sessions-live FR-113: the tasks « En file », under their parent; a click opens the Atelier at the task.
  queued: QueuedSession[];
  onOpenQueued: (task: QueuedSession) => void;
}

// sessions-live FR-91: the list's trees — each row's depth and children —, the parents folded, and their fold.
export interface TreeView {
  nodes: ReadonlyMap<string, TreeNode>;
  foldedIds: ReadonlySet<string>;
  onFold: (id: string) => void;
  // The parents whose archived children show under them.
  archivedShownIds: ReadonlySet<string>;
  onShowArchived: (id: string) => void;
}

// sessions-live FR-91: a child's row indented one step per level (three at most), and the parent's fold.
function treeOf(s: Session, tree: TreeView | undefined) {
  const node = tree?.nodes.get(s.id);
  const depth = node?.depth ?? 0;
  return { depth, childCount: node?.childCount ?? 0, archivedCount: node?.archivedCount ?? 0, style: { "--depth": Math.min(depth, 3) } as CSSProperties };
}

// sessions-live FR-91: the rows' guide lines, over the rows shown.
const guidesOf = (sessions: Session[], tree: TreeView | undefined) => treeGuides(sessions, (id) => tree?.nodes.get(id)?.depth ?? 0);

// sessions-live FR-98: the bug monitor's stripe and tint; FR-109: a dev agent's.
const agentClass = (s: Pick<Session, "isBugMonitor" | "isDevAgent">) => (s.isBugMonitor ? styles.monitor : s.isDevAgent ? styles.devAgent : "");
const agentRowClass = (a: Agent) => (a.kind === "bugMonitor" ? styles.monitor : styles.devAgent);

// sessions-live FR-91: in a child's indent, a line per ancestor level that goes on below, and the elbow to it, its line
// going on while a sibling follows.
function TreeLines({ depth, guide }: { depth: number; guide: TreeGuide | undefined }) {
  if (depth === 0 || guide === undefined) return null;
  const level = Math.min(depth, 3) - 1;
  return (
    <span className={styles.guides} aria-hidden="true">
      {guide.openLevels.map((isOpenLevel, k) => isOpenLevel && <span key={k} className={styles.guide} style={{ "--level": k } as CSSProperties} />)}
      {!guide.isLast && <span className={styles.guide} style={{ "--level": level } as CSSProperties} />}
      <span className={styles.elbow} style={{ "--level": level } as CSSProperties} />
    </span>
  );
}

// sessions-live FR-11: two lines per session — state, request and age, then type and project, the context and the counts.
export function SessionList({
  sessions,
  projectName,
  now,
  selectedId,
  outdatedIds,
  actions,
  showProject,
  metaChars,
  pickedIds,
  tree,
  agentRows = [],
  queuedRoots = [],
}: {
  sessions: Session[];
  projectName: (projectId: string) => string;
  now: number;
  selectedId: string | null;
  outdatedIds: ReadonlySet<string>;
  actions: SessionActions;
  showProject: boolean;
  // The longest second line of every list on the page, so all their columns line up (FR-11).
  metaChars: number;
  // sessions-live FR-78: in selection mode, the picked sessions; a row that can be archived then toggles on a click.
  pickedIds: ReadonlySet<string> | null;
  tree?: TreeView;
  // sessions-live FR-103: the block's agents with no session among its rows, first.
  agentRows?: Agent[];
  // sessions-live FR-113: the block's tasks « En file » whose parent no list shows, last.
  queuedRoots?: QueuedSession[];
}) {
  const projectOf = new Map(sessions.map((p) => [p.id, p.projectId]));
  const guides = guidesOf(sessions, tree);
  const queuedOf = queuedRowsOf(sessions, tree, actions.queued);
  return (
    <ul className={styles.rows} style={{ "--meta-ch": metaChars } as CSSProperties}>
      {agentRows.map((a) => (
        <li key={`${a.targetId} ${a.kind}`} className={`${styles.row} ${agentRowClass(a)} ${styles.dim}`}>
          <button type="button" className={styles.main} disabled={!canOpen(a)} onClick={() => actions.agents.onOpen(a)}>
            <span className={styles.badge}>
              <AgentStateLabel label={agentStateText(a)} />
            </span>
            <span className={styles.request}>
              <span className={styles.agentIcon}>
                <AgentIcon agent={a} />
              </span>
              {t(`sessions.agent.${a.kind}`)}
            </span>
            <span className={styles.age} />
            <span className={styles.meta}>
              <span className={styles.metaText}>{t("sessions.agent.lane")}</span>
            </span>
            <span className={`${styles.context} ${styles.calm}`}>
              <span className={styles.text}>{agentHint(a)}</span>
            </span>
            <span className={styles.counts} />
          </button>
          <span className={styles.actions}>
            <AgentButtons agent={a} actions={actions.agents} />
          </span>
        </li>
      ))}
      {sessions.map((s) => {
        const tint = !isTodo(s) ? "" : s.state === "stopped" ? styles.danger : styles.warn;
        const isPickable = pickedIds !== null && s.canArchive;
        const isPicked = isPickable && pickedIds.has(s.id);
        const { depth, childCount, archivedCount, style } = treeOf(s, tree);
        // FR-91: a child's project shows when it differs from its parent's.
        const isProjectShown = showProject || (depth > 0 && s.parentId !== null && projectOf.get(s.parentId) !== s.projectId);
        return (
          <Fragment key={s.id}>
          <li style={style} className={`${styles.row} ${tint} ${agentClass(s)} ${s.id === selectedId ? styles.selected : ""} ${isOpen(s) ? "" : styles.dim} ${depth > 0 ? styles.child : ""} ${guides.get(s.id)?.hasChildShown ? styles.parentOpen : ""}`}>
            <TreeLines depth={depth} guide={guides.get(s.id)} />
            <button
              type="button"
              className={styles.main}
              onClick={() => actions.onOpen(s.id)}
              aria-current={s.id === selectedId || undefined}
              aria-pressed={isPickable ? isPicked : undefined}
            >
              <span className={styles.badge}>
                {isPickable && <PickMark isPicked={isPicked} />}
                <StateLabel session={s} />
                <span className={styles.narrowOrigin}>
                  <OriginTag session={s} />
                </span>
                <WorktreeMark session={s} isNarrowOnly />
              </span>
              <span className={styles.request} title={requestText(s)}>
                <AgentMark session={s} />
                {titleText(s)}
              </span>
              <span className={styles.age}>
                <BugCountChip session={s} monitorBugs={actions.monitorBugs} onOpenBugs={actions.onOpenBugs} />
                <AgeLabel session={s} now={now} />
                <span className={styles.warningSlot}>{outdatedIds.has(s.id) && <PluginWarning session={s} />}</span>
              </span>
              <span className={styles.meta}>
                <span className={styles.metaText}>
                  <span style={{ color: laneColor(s) }}>{workLabel(s)}</span>
                  <LandedVersion session={s} />
                  <ModelTag session={s} />
                  <OriginTag session={s} />
                  {isProjectShown && ` · ${projectName(s.projectId)}`}
                </span>
                <WorktreeMark session={s} />
              </span>
              <RowContext session={s} now={now} />
              <span className={styles.counts}>
                <FilesCount session={s} />
                {s.usage && <span className={styles.tokens}><TokenCount count={totalTokens(s.usage.tokens)} /></span>}
                {s.contextTokens !== null && (
                  <span className={styles.tokens} title={t("sessions.context.title", { count: exactTokens(s.contextTokens) })}>
                    {t("sessions.context.short", { tokens: formatTokens(s.contextTokens) })}
                  </span>
                )}
              </span>
            </button>
            {/* sessions-live FR-77: a launch the export has not seen yet is only stopped and watched, from its card or detail. */}
            {!isLaunch(s) && <RowActions session={s} actions={actions} className={styles.actions} />}
            {tree && (childCount > 0 || archivedCount > 0) && (
              <FoldButton
                count={childCount}
                depth={depth}
                isFolded={tree.foldedIds.has(s.id)}
                onToggle={() => tree.onFold(s.id)}
                archivedCount={archivedCount}
                isArchivedShown={tree.archivedShownIds.has(s.id)}
                onToggleArchived={() => tree.onShowArchived(s.id)}
              />
            )}
          </li>
          {queuedOf.get(s.id)?.map(({ task, depth: at }) => <QueuedRow key={task.taskId} task={task} depth={at} isCompact={false} onOpen={actions.onOpenQueued} />)}
          </Fragment>
        );
      })}
      {queuedRoots.map((task) => <QueuedRow key={task.taskId} task={task} depth={0} isCompact={false} onOpen={actions.onOpenQueued} />)}
    </ul>
  );
}

// sessions-live FR-11: the buttons that close a row, across both lines; FR-82: in a compact row, shown on hover.
function RowActions({ session: s, actions, className }: { session: Session; actions: SessionActions; className: string | undefined }) {
  const agent = agentOf(s, actions.agents.agents);
  return (
    <span className={className}>
      {agent && <AgentButtons agent={agent} actions={actions.agents} />}
      <NextButton session={s} onCopy={actions.onCopyNext} onStart={actions.onStartNext} />
      <PinButton session={s} flags={actions.flags} />
      <IconButton
        label={s.note ? t("sessions.actions.editNote") : t("sessions.actions.note")}
        tone={s.note ? "mark" : "muted"}
        tooltip={s.note ? <NoteTip note={s.note} /> : undefined}
        onClick={() => actions.onEditNote(s)}
      >
        <NoteIcon />
      </IconButton>
      <IconButton label={t("sessions.actions.open")} tone="accent" onClick={() => actions.onResume(s)}>
        <OpenIcon />
      </IconButton>
    </span>
  );
}

// sessions-live FR-82: while a session is open, one compact row per session — the state's dot, the request and the age
// with the note's and the pin's marks, then the type of work, the worktree's tree and the context; the buttons of FR-11
// in the age's place while the row is hovered or focused.
export function CompactSessionList({
  sessions,
  now,
  selectedId,
  outdatedIds,
  actions,
  pickedIds,
  tree,
  agentRows = [],
  queuedRoots = [],
}: {
  sessions: Session[];
  now: number;
  selectedId: string | null;
  outdatedIds: ReadonlySet<string>;
  actions: SessionActions;
  pickedIds: ReadonlySet<string> | null;
  tree?: TreeView;
  agentRows?: Agent[];
  // sessions-live FR-113: the block's tasks « En file » whose parent no list shows, last.
  queuedRoots?: QueuedSession[];
}) {
  const guides = guidesOf(sessions, tree);
  const queuedOf = queuedRowsOf(sessions, tree, actions.queued);
  return (
    <ul className={styles.compact}>
      {agentRows.map((a) => (
        <li key={`${a.targetId} ${a.kind}`} className={`${styles.crow} ${agentRowClass(a)} ${styles.dim}`}>
          <button type="button" className={styles.cmain} disabled={!canOpen(a)} onClick={() => actions.agents.onOpen(a)}>
            <span className={styles.cdot} role="img" aria-label={agentStateText(a)} title={agentStateText(a)}>
              <StatusDot tone="off" />
            </span>
            <span className={styles.crequest}>
              <span className={styles.agentIcon}>
                <AgentIcon agent={a} />
              </span>
              {t(`sessions.agent.${a.kind}`)}
            </span>
            <span className={styles.cmeta}>
              <span className={styles.clane}>{agentStateText(a)}</span>
            </span>
          </button>
          <span className={styles.cage} />
          <span className={styles.cactions}>
            <AgentButtons agent={a} actions={actions.agents} />
          </span>
        </li>
      ))}
      {sessions.map((s) => {
        const isPickable = pickedIds !== null && s.canArchive;
        const isPicked = isPickable && pickedIds.has(s.id);
        const { depth, childCount, archivedCount, style } = treeOf(s, tree);
        return (
          <Fragment key={s.id}>
          <li style={style} className={`${styles.crow} ${agentClass(s)} ${s.id === selectedId ? styles.selected : ""} ${isOpen(s) ? "" : styles.dim} ${depth > 0 ? styles.child : ""} ${guides.get(s.id)?.hasChildShown ? styles.parentOpen : ""}`}>
            <TreeLines depth={depth} guide={guides.get(s.id)} />
            <button type="button" className={styles.cmain} onClick={() => actions.onOpen(s.id)} aria-current={s.id === selectedId || undefined} aria-pressed={isPickable ? isPicked : undefined}>
              {isPickable ? (
                <span className={styles.cdot}>
                  <PickMark isPicked={isPicked} />
                </span>
              ) : (
                <CompactDot session={s} />
              )}
              {outdatedIds.has(s.id) && (
                <span className={styles.cwarn}>
                  <PluginWarning session={s} />
                </span>
              )}
              <span className={styles.crequest} title={requestText(s)}>
                <AgentMark session={s} />
                {titleText(s)}
              </span>
              <span className={styles.cmeta}>
                <span className={styles.clane} style={{ color: laneColor(s) }}>
                  {workLabel(s)}
                  <LandedVersion session={s} />
                  <ModelTag session={s} />
                </span>
                <WorktreeMark session={s} />
                <RowContext session={s} now={now} />
              </span>
            </button>
            <span className={styles.cage}>
              <BugCountChip session={s} monitorBugs={actions.monitorBugs} onOpenBugs={actions.onOpenBugs} />
              {s.note && (
                <span className={styles.cnote} title={s.note}>
                  <NoteIcon />
                </span>
              )}
              {actions.flags.isPinned(s) && (
                <span className={styles.cflag} title={t(isAlwaysPinned(s) ? "sessions.row.alwaysPinned" : "sessions.row.pinned")}>
                  <PinIcon isFilled />
                </span>
              )}
              <AgeLabel session={s} now={now} />
            </span>
            {!isLaunch(s) && <RowActions session={s} actions={actions} className={styles.cactions} />}
            {tree && (childCount > 0 || archivedCount > 0) && (
              <FoldButton
                count={childCount}
                depth={depth}
                isFolded={tree.foldedIds.has(s.id)}
                onToggle={() => tree.onFold(s.id)}
                archivedCount={archivedCount}
                isArchivedShown={tree.archivedShownIds.has(s.id)}
                onToggleArchived={() => tree.onShowArchived(s.id)}
              />
            )}
          </li>
          {queuedOf.get(s.id)?.map(({ task, depth: at }) => <QueuedRow key={task.taskId} task={task} depth={at} isCompact onOpen={actions.onOpenQueued} />)}
          </Fragment>
        );
      })}
      {queuedRoots.map((task) => <QueuedRow key={task.taskId} task={task} depth={0} isCompact onOpen={actions.onOpenQueued} />)}
    </ul>
  );
}

// sessions-live FR-113: the tasks « En file » after the rows of their parent's subtree.
const queuedRowsOf = (sessions: Session[], tree: TreeView | undefined, queued: QueuedSession[]) => queuedAfter(sessions, (id) => tree?.nodes.get(id)?.depth ?? 0, tree?.foldedIds ?? new Set(), queued);

// sessions-live FR-113: a task « En file »'s row, under its parent: its badge (a dot when compact), its name, « position
// {n} » in its age's place, and its request; a click opens its project's Atelier at that task.
function QueuedRow({ task, depth, isCompact, onOpen }: { task: QueuedSession; depth: number; isCompact: boolean; onOpen: (task: QueuedSession) => void }) {
  const style = { "--depth": Math.min(depth, 3) } as CSSProperties;
  const position = t("sessions.queued.position", { position: task.position });
  if (isCompact)
    return (
      <li style={style} className={`${styles.crow} ${styles.dim} ${depth > 0 ? styles.child : ""}`}>
        <button type="button" className={styles.cmain} title={t("sessions.queued.hint")} onClick={() => onOpen(task)}>
          <span className={styles.cdot} role="img" aria-label={t("sessions.queued.state")} title={t("sessions.queued.state")}>
            <StatusDot tone="off" />
          </span>
          <span className={styles.crequest} title={task.request}>
            {task.name}
          </span>
          <span className={styles.cmeta}>
            <span className={styles.clane}>{t("sessions.queued.state")}</span>
          </span>
        </button>
        <span className={styles.cage}>{position}</span>
      </li>
    );
  return (
    <li style={style} className={`${styles.row} ${styles.dim} ${depth > 0 ? styles.child : ""}`}>
      <button type="button" className={styles.main} title={t("sessions.queued.hint")} onClick={() => onOpen(task)}>
        <span className={styles.badge}>
          <QueuedLabel />
        </span>
        <span className={styles.request} title={task.request}>
          {task.name}
        </span>
        <span className={styles.age}>{position}</span>
        <span className={styles.meta}>
          <span className={styles.metaText}>{task.launcher === "person" ? t("sessions.queued.byPerson") : task.launcher === "dev-agent" ? t("sessions.queued.byDevAgent") : (task.launcherName ?? t("sessions.queued.byOrchestrator"))}</span>
        </span>
        <span className={`${styles.context} ${styles.calm}`}>
          <span className={styles.text}>{task.request}</span>
        </span>
        <span className={styles.counts} />
      </button>
    </li>
  );
}

// sessions-live FR-103: an agent's row opens its session, else starts the dev agent switched on (FR-101).
const canOpen = (a: Agent) => a.sessionId !== null || (a.kind === "devAgent" && a.isEnabled);

// sessions-live FR-82: the state's dot.
function CompactDot({ session: s }: { session: Session }) {
  const label = stateLabel(s);
  return (
    <span className={styles.cdot} role="img" aria-label={label} title={label}>
      <StatusDot tone={toneOf(s)} />
    </span>
  );
}

// sessions-live FR-11: what is awaited in its state's colour, else the step at work, else the next action in violet;
// FR-74: the time left of its oldest wait « en attente ».
function RowContext({ session, now }: { session: Session; now: number }) {
  const context = rowContext(session);
  if (context.kind === "awaited") {
    const { kind, text } = context.awaited;
    const left = session.waits.map((w) => timeLeft(w, now)).find((ms) => ms !== null);
    return (
      <span className={`${styles.context} ${kind === "error" ? styles.dangerText : styles.warnText}`}>
        <AwaitedIcon kind={kind} />
        <span className={styles.text}>{text}</span>
        {left != null && <span className={styles.left}>{countdownText(left)}</span>}
      </span>
    );
  }
  if (context.kind === "next") {
    return (
      <span className={styles.context}>
        <span className={styles.chip}>
          <PromptIcon />
          <span className={styles.text}>{context.command}</span>
        </span>
      </span>
    );
  }
  return (
    <span className={`${styles.context} ${styles.calm}`}>
      <span className={styles.text}>{context.kind === "step" ? context.text : t("sessions.row.nothing")}</span>
    </span>
  );
}

// sessions-live FR-11: the note, whole, in the card the note button shows on hover.
function NoteTip({ note }: { note: string }) {
  return (
    <span className={styles.tip}>
      <span className={styles.tipTitle}>{t("sessions.note.label")}</span>
      <span>{note}</span>
    </span>
  );
}

// sessions-live FR-52: a fir tree for a worktree's session, its card (name, branch, folder) shown on hover, on the
// row's keyboard focus, or on a tap of the tree, which then does not open the detail. `isNarrowOnly`: the copy after
// the badge, shown below 900 px only, where the second line is hidden.
function WorktreeMark({ session, isNarrowOnly = false }: { session: Session; isNarrowOnly?: boolean }) {
  const [isShown, setShown] = useState(false);
  const name = worktreeOf(session.folder);
  if (name === null) return null;
  const toggle = (e: MouseEvent) => {
    e.stopPropagation();
    setShown((shown) => !shown);
  };
  const where = isNarrowOnly ? styles.narrowTree : styles.wideTree;
  return (
    <>
      <span
        className={`${styles.tree} ${where} ${isShown ? styles.treeShown : ""}`}
        onClick={toggle}
        onMouseLeave={() => setShown(false)}
      >
        <span
          role="img"
          aria-label={session.branch ? t("sessions.worktree.label", { name, branch: session.branch }) : t("sessions.worktree.name", { name })}
          className={styles.treeIcon}
        >
          <TreeIcon />
        </span>
        <span className={styles.treeTip} aria-hidden="true">
          <b>{t("sessions.worktree.name", { name })}</b>
          {session.branch && (
            <span>
              <span className={styles.treeKey}>{t("sessions.worktree.branch")}</span> <span className={styles.mono}>{session.branch}</span>
            </span>
          )}
          <span className={`${styles.treeKey} ${styles.mono}`}>{session.folder}</span>
        </span>
      </span>
      {/* sessions-live FR-97: the slot of the worktree's live run. */}
      {session.slot !== null && (
        <span role="img" className={`${styles.slot} ${where}`} title={t("sessions.slot.label", { number: session.slot })} aria-label={t("sessions.slot.label", { number: session.slot })}>
          {session.slot}
        </span>
      )}
    </>
  );
}
