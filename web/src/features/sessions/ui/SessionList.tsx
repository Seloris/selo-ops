import { Fragment, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import type { SessionFlags } from "../data/useSessionFlags.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { PinIcon, NoteIcon, OpenIcon, PromptIcon, TreeIcon } from "../../../shared/ui/icons.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import { AGENT_ORDER, agentOf, agentRankOf, isAlwaysPinned, isLaunch, isOpen, isTodo, treeCards, treeGuides, worktreeOf, type Session, type TreeGuide, type TreeNode } from "../data/sessionView.ts";
import { AgentButtons, AgentIcon, AgentStateLabel, type AgentActions } from "./AgentControls.tsx";
import { agentClassOf, agentHint, canOpenAgent, agentKindClass, agentName, agentStateText, agentToneOf, type AgentEntry } from "./agentsStrip.ts";
import type { MonitorBugs } from "../../bugs/ui/bugView.ts";
import { AgeLabel, AgentMark, AwaitedIcon, BaseCheckoutTag, BugCountChip, CommitYesButton, ContextGauge, FilesCount, LandedVersion, ModelTag, OriginTag, PickMark, PluginWarning, StateLabel } from "./SessionBits.tsx";
import type { LaunchPlace } from "./launchChoice.ts";
import { InlineReplyButton, InlineReplyField, type InlineReply } from "./InlineReply.tsx";
import { laneColor, requestText, rowContext, titleText, stateLabel, toneOf, workLabel } from "./sessionText.ts";
import { PinButton } from "./PinControls.tsx";
import { FoldButton } from "./SubSessions.tsx";
import { NextButton } from "./NextAction.tsx";
import { formatTokens, totalTokens } from "./usage.ts";
import { TokenCount } from "./UsageParts.tsx";
import { countdownText, timeLeft } from "./waits.ts";
import type { DevLaunch, DevLaunchDefaults } from "../../workbench/ui/devLaunch.ts";
import styles from "./SessionList.module.css";

export interface SessionActions {
  onOpen: (id: string) => void;
  onResume: (session: Session) => void;
  onToggleNext: (id: string) => void;
  // `command`: one of the detail's next steps (sessions-live FR-48), else the next action.
  onCopyNext: (session: Session, command?: string) => void;
  // sessions-live FR-66: launches an « Action suivante », the same `command`, in `place` (else the default choice);
  // absent while the CLI mode is off.
  // FR-149: `launch`, a dev command's launch choices.
  onStartNext?: (session: Session, command?: string, place?: LaunchPlace, launch?: DevLaunch) => void;
  // FR-149: the presets of a dev command's launch menu, undefined while the settings are unread.
  launchDefaults: DevLaunchDefaults | undefined;
  // sessions-live FR-117: « Oui, commit » sent as the session's reply, absent while the CLI mode is off; `replyingId`: the
  // session whose reply is on its way, one at a time on the page.
  onYesCommit?: (session: Session) => void;
  // sessions-live FR-125, FR-142: a reply sent in one click from the detail's action bar, its outcome in a toast.
  onQuickReply: (session: Session, prompt: string) => void;
  replyingId: string | null;
  // sessions-live FR-126: « Répondre » on a row, a card or a sub-session line.
  inlineReply: InlineReply;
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
  // sessions-live FR-141: by landed session, the landing shown as a compact line under its row (`landingLinesOf`).
  landingLines: ReadonlyMap<string, Session>;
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

// sessions-live FR-11: a row per session, each tree (FR-91) on one card; FR-82: the row laid out by the list's width.
export function SessionList({
  sessions,
  projectName,
  now,
  selectedId,
  outdatedIds,
  actions,
  showProject,
  pickedIds,
  tree,
  agentRows = [],
  projectLogo,
}: {
  sessions: Session[];
  projectName: (projectId: string) => string;
  // sessions-live FR-17, FR-120: the project's small logo before its name, on the rows of « Fermées » and « Archivées ».
  projectLogo?: (projectId: string) => ReactNode;
  now: number;
  selectedId: string | null;
  outdatedIds: ReadonlySet<string>;
  actions: SessionActions;
  showProject: boolean;
  // sessions-live FR-78: in selection mode, the picked sessions; a row that can be archived then toggles on a click.
  pickedIds: ReadonlySet<string> | null;
  tree?: TreeView;
  // sessions-live FR-103: the block's agents with no session among its rows, first.
  agentRows?: AgentEntry[];
}) {
  const projectOf = new Map(sessions.map((p) => [p.id, p.projectId]));
  const depthOf = (id: string) => tree?.nodes.get(id)?.depth ?? 0;
  const isAttached = (s: Session) => tree?.nodes.get(s.id)?.isAttached === true;
  // FR-122: an attached landing is a sub-line of its parent's row, no tree line, the parent not marked open.
  const guides = treeGuides(sessions.filter((s) => !isAttached(s)), depthOf);
  const row = (s: Session) => {
    if (isAttached(s)) return <AttachedLine key={s.id} session={s} depth={depthOf(s.id) - 1} now={now} selectedId={selectedId} actions={actions} pickedIds={pickedIds} />;
    const tint = !isTodo(s) ? "" : s.state === "stopped" ? styles.danger : styles.warn;
    const isPickable = pickedIds !== null && s.canArchive;
    const isPicked = isPickable && pickedIds.has(s.id);
    const { depth, childCount, archivedCount, style } = treeOf(s, tree);
    // FR-91: a child's project shows when it differs from its parent's.
    const isProjectShown = showProject || (depth > 0 && s.parentId !== null && projectOf.get(s.parentId) !== s.projectId);
    return (
      <Fragment key={s.id}>
        <div style={style} className={`${styles.row} ${tint} ${agentClassOf(s, styles)} ${s.id === selectedId ? styles.selected : ""} ${isOpen(s) ? "" : styles.dim} ${depth > 0 ? styles.child : ""} ${guides.get(s.id)?.hasChildShown ? styles.parentOpen : ""}`}>
          <TreeLines depth={depth} guide={guides.get(s.id)} />
          <button
            type="button"
            className={styles.main}
            onClick={() => actions.onOpen(s.id)}
            aria-current={s.id === selectedId || undefined}
            aria-pressed={isPickable ? isPicked : undefined}
          >
            {isPickable ? (
              <span className={styles.dot}>
                <PickMark isPicked={isPicked} />
              </span>
            ) : (
              <CompactDot session={s} />
            )}
            <span className={styles.badge}>
              {isPickable && <PickMark isPicked={isPicked} />}
              <StateLabel session={s} />
            </span>
            <span className={styles.request} title={requestText(s)}>
              <AgentMark session={s} />
              {titleText(s)}
            </span>
            <RowContext session={s} now={now} />
            <span className={styles.meta}>
              <span className={styles.lane} style={{ color: laneColor(s) }}>
                {workLabel(s)}
                <LandedVersion session={s} />
                {isProjectShown && (
                  <>
                    {" · "}
                    {projectLogo?.(s.projectId)} {projectName(s.projectId)}
                  </>
                )}
              </span>
              <span className={styles.tags}>
                <ModelTag session={s} />
                <span className={styles.origin}>
                  <OriginTag session={s} />
                </span>
              </span>
              {/* FR-155: in the fir tree's place (FR-52), the tags' column keeping its width. */}
              <BaseCheckoutTag session={s} />
              <WorktreeMark session={s} />
            </span>
            <span className={styles.counts}>
              <span className={styles.gauge}>{s.contextTokens !== null && <ContextGauge session={s} label={t("sessions.context.short", { tokens: formatTokens(s.contextTokens) })} />}</span>
              <span className={styles.files}>
                <FilesCount session={s} />
              </span>
              <span className={styles.tokens}>{s.usage && <TokenCount count={totalTokens(s.usage.tokens)} />}</span>
            </span>
            <span className={styles.age}>
              <BugCountChip session={s} monitorBugs={actions.monitorBugs} onOpenBugs={actions.onOpenBugs} />
              {s.note && (
                <span className={styles.noteMark} title={s.note}>
                  <NoteIcon />
                </span>
              )}
              {actions.flags.isPinned(s) && (
                <span className={styles.pinMark} title={t(isAlwaysPinned(s) ? "sessions.row.alwaysPinned" : "sessions.row.pinned")}>
                  <PinIcon isFilled />
                </span>
              )}
              <AgeLabel session={s} now={now} />
              {outdatedIds.has(s.id) && <PluginWarning session={s} />}
            </span>
          </button>
          {/* sessions-live FR-77: a launch the export has not seen yet is only stopped and watched, from its card or detail. */}
          {!isLaunch(s) && <RowActions session={s} actions={actions} />}
          {/* sessions-live FR-117: « Oui, commit » on a line under the row, shown whatever the hover and the list's width. */}
          {s.state === "awaiting-commit" && (
            <span className={styles.yes}>
              <CommitYesButton session={s} onYes={actions.onYesCommit} busyId={actions.replyingId} />
            </span>
          )}
          <InlineReplyField session={s} place="row" reply={actions.inlineReply} />
        </div>
        {/* FR-141: the release train that landed it, a line of its own card, no child of it. */}
        {actions.landingLines.has(s.id) && <AttachedLine session={actions.landingLines.get(s.id)!} depth={depth} now={now} selectedId={selectedId} actions={actions} pickedIds={pickedIds} />}
        {tree && (childCount > 0 || archivedCount > 0) && (
          <div className={styles.foldRow}>
            <FoldButton
              count={childCount}
              depth={depth}
              isFolded={tree.foldedIds.has(s.id)}
              onToggle={() => tree.onFold(s.id)}
              archivedCount={archivedCount}
              isArchivedShown={tree.archivedShownIds.has(s.id)}
              onToggleArchived={() => tree.onShowArchived(s.id)}
            />
          </div>
        )}
      </Fragment>
    );
  };
  // FR-103: the agents' rows, with a session shown or not, in their order, before the other trees.
  const items = [
    ...agentRows.map((e) => ({ rank: AGENT_ORDER.indexOf(e.agent.kind), node: <AgentRow key={`${e.agent.targetId} ${e.agent.kind}`} entry={e} name={agentName(projectName(e.agent.projectId), e.agent.kind)} now={now} actions={actions} /> })),
    ...treeCards(sessions, depthOf).map((card) => ({
      rank: agentRankOf(card[0]!),
      node: (
        <li key={card[0]!.id} className={styles.card}>
          {card.map(row)}
        </li>
      ),
    })),
  ].sort((a, b) => a.rank - b.rank);
  return <ul className={`${styles.rows} ${agentRows.length > 0 || sessions.some((s) => agentOf(s, actions.agents.agents)) ? styles.withAgents : ""}`}>{items.map((i) => i.node)}</ul>;
}

// sessions-live FR-103: an agent with no open session among the rows: its icon, name, state, context line, model tag, its
// buttons, and « Ouvrir » while its session is listed; a click on it opens it as `onOpen` says.
function AgentRow({ entry, name, now, actions }: { entry: AgentEntry; name: string; now: number; actions: SessionActions }) {
  const { agent, session } = entry;
  const label = agentStateText(entry.state);
  const tone = agentToneOf(entry);
  return (
    <li className={styles.card}>
      <div className={`${styles.row} ${styles.agentRow} ${agentKindClass(agent.kind, styles)} ${entry.isTodo ? styles.warn : styles.dim}`}>
        <button type="button" className={styles.main} disabled={!canOpenAgent(agent)} onClick={() => actions.agents.onOpen(agent)}>
          <span className={styles.dot} role="img" aria-label={label} title={label}>
            <StatusDot tone={tone} />
          </span>
          <span className={styles.badge}>
            <AgentStateLabel label={label} tone={tone} />
          </span>
          <span className={styles.request}>
            <span className={styles.agentIcon}>
              <AgentIcon kind={agent.kind} />
            </span>
            {name}
          </span>
          <span className={`${styles.context} ${entry.isTodo ? styles.warnText : styles.calm}`}>
            <span className={styles.text}>{agentHint(entry)}</span>
          </span>
          <span className={styles.meta}>
            <span className={styles.lane}>{t("sessions.agent.lane")}</span>
            <span className={styles.tags}>{session && <ModelTag session={session} />}</span>
          </span>
          <span className={styles.counts} />
          <span className={styles.age}>{session && <AgeLabel session={session} now={now} />}</span>
        </button>
        <span className={styles.actions}>
          <AgentButtons agent={agent} actions={actions.agents} />
          {session && (
            <IconButton label={t("sessions.agent.openSession")} tone="accent" onClick={() => actions.onResume(session)}>
              <OpenIcon />
            </IconButton>
          )}
        </span>
      </div>
    </li>
  );
}

// sessions-live FR-122: a landing session attached under its parent's row, on its card: one compact line, always shown,
// its state's dot, its title, what it awaits, its type of work and version, its age, and FR-117's « Oui, commit ».
function AttachedLine({
  session: s,
  depth,
  now,
  selectedId,
  actions,
  pickedIds,
}: {
  session: Session;
  // Its parent's depth: the line starts under its parent's request.
  depth: number;
  now: number;
  selectedId: string | null;
  actions: SessionActions;
  pickedIds: ReadonlySet<string> | null;
}) {
  const isPickable = pickedIds !== null && s.canArchive;
  const isPicked = isPickable && pickedIds.has(s.id);
  const context = rowContext(s);
  const tint = !isTodo(s) ? "" : s.state === "stopped" ? styles.dangerText : styles.warnText;
  return (
    <div style={{ "--depth": Math.min(depth, 3) } as CSSProperties} className={`${styles.subLine} ${s.id === selectedId ? styles.selected : ""} ${isOpen(s) ? "" : styles.dim}`}>
      <button type="button" className={styles.subMain} onClick={() => actions.onOpen(s.id)} aria-current={s.id === selectedId || undefined} aria-pressed={isPickable ? isPicked : undefined}>
        {isPickable ? <PickMark isPicked={isPicked} /> : <CompactDot session={s} />}
        <span className={styles.subTitle} title={requestText(s)}>
          {titleText(s)}
        </span>
        {context.kind === "awaited" && <span className={`${styles.subContext} ${tint}`}>{context.awaited.text}</span>}
        <span className={styles.lane} style={{ color: laneColor(s) }}>
          {workLabel(s)}
          <LandedVersion session={s} />
        </span>
        <AgeLabel session={s} now={now} />
      </button>
      <CommitYesButton session={s} onYes={actions.onYesCommit} busyId={actions.replyingId} />
      <InlineReplyButton session={s} place="attached" reply={actions.inlineReply} />
      <InlineReplyField session={s} place="attached" reply={actions.inlineReply} />
    </div>
  );
}

// sessions-live FR-11: the buttons that close a row; FR-82: below 900 px of list, shown over the age on hover or focus.
function RowActions({ session: s, actions }: { session: Session; actions: SessionActions }) {
  const agent = agentOf(s, actions.agents.agents);
  return (
    <span className={styles.actions}>
      {agent && <AgentButtons agent={agent} actions={actions.agents} />}
      <NextButton session={s} onCopy={actions.onCopyNext} onStart={actions.onStartNext} />
      <InlineReplyButton session={s} place="row" reply={actions.inlineReply} />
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

// sessions-live FR-82: the state's dot, in its badge's place below 480 px of list.
function CompactDot({ session: s }: { session: Session }) {
  const label = stateLabel(s);
  return (
    <span className={styles.dot} role="img" aria-label={label} title={label}>
      <StatusDot tone={toneOf(s)} />
    </span>
  );
}

// sessions-live FR-11: what is awaited in its state's colour, else the step at work, else the next action in violet,
// else nothing (its area kept, so that the row's layout holds);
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
      {context.kind === "step" && <span className={styles.text}>{context.text}</span>}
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
// row's keyboard focus, or on a tap of the tree, which then does not open the detail.
function WorktreeMark({ session }: { session: Session }) {
  const [isShown, setShown] = useState(false);
  const name = worktreeOf(session.folder);
  if (name === null) return null;
  const toggle = (e: MouseEvent) => {
    e.stopPropagation();
    setShown((shown) => !shown);
  };
  return (
    <>
      <span className={`${styles.tree} ${isShown ? styles.treeShown : ""}`} onClick={toggle} onMouseLeave={() => setShown(false)}>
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
        <span role="img" className={styles.slot} title={t("sessions.slot.label", { number: session.slot })} aria-label={t("sessions.slot.label", { number: session.slot })}>
          {session.slot}
        </span>
      )}
    </>
  );
}
