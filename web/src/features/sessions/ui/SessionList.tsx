import { Fragment, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import type { SessionFlags } from "../data/useSessionFlags.ts";
import type { RecreateMode } from "../data/useRecreateSessionMutation.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { PinIcon, OpenIcon, PromptIcon, RenameIcon, TreeIcon } from "../../../shared/ui/icons.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import { AGENT_ORDER, agentKeyOf, agentOf, agentRankOf, isAlwaysPinned, isLaunch, isOpen, isTodo, treeCards, treeGuides, worktreeOf, type Session, type TreeGuide, type TreeNode } from "../data/sessionView.ts";
import { AgentButtons, AgentIcon, AgentStateLabel, type AgentActions } from "./AgentControls.tsx";
import { agentClassOf, agentHint, canOpenAgent, agentKindClass, agentName, agentStateText, agentToneOf, type AgentEntry } from "./agentsStrip.ts";
import type { MonitorBugs } from "../../bugs/ui/bugView.ts";
import { AgeLabel, AgentMark, AwaitedIcon, BaseCheckoutTag, BugCountChip, CommitYesButton, ContextGauge, FilesCount, LandedVersion, ModelTag, NoteText, OriginTag, PickMark, PluginBadge, StateLabel, GuidedChip, ElapsedTime } from "./SessionBits.tsx";
import type { LaunchPlace } from "./launchChoice.ts";
import { InlineReplyButton, InlineReplyField, type InlineReply } from "./InlineReply.tsx";
import { LandingProgress, MergeHint, WorkRows } from "./LandingWorks.tsx";
import type { mergeHintOf, WorkView } from "./landingWorks.ts";
import { endingText, fullTitleOf, guidedChipOf, laneColor, requestText, rowContext, stateLabel, toneOf, workLabel, type PluginMark } from "./sessionText.ts";
import { PinButton } from "./PinControls.tsx";
import { FoldButton } from "./SubSessions.tsx";
import { NextButton } from "./NextAction.tsx";
import { formatTokens, totalTokens } from "./usage.ts";
import { TokenCount } from "./UsageParts.tsx";
import type { DevLaunch, DevLaunchDefaults } from "../../workbench/ui/devLaunch.ts";
import styles from "./SessionList.module.css";

export interface SessionActions {
  onOpen: (id: string) => void;
  // sessions-live FR-256: the title of the session testing on the instance another waits for.
  titleOf: (id: string) => string | null;
  onResume: (session: Session) => void;
  onToggleNext: (id: string) => void;
  // `command`: one of the detail's next steps (sessions-live FR-48), else the next action.
  onCopyNext: (session: Session, command?: string) => void;
  // sessions-live FR-66: launches an « Action suivante », the same `command`, in `place` (else the default choice);
  // absent while the CLI mode is off.
  // FR-149: `launch`, a dev command's launch choices.
  onStartNext?: (session: Session, command?: string, place?: LaunchPlace, launch?: DevLaunch) => void;
  // FR-183: a session's parent, when the list holds it: the default target of its « Action suivante ».
  parentOf: (session: Session) => Session | undefined;
  // FR-149: the presets of a dev command's launch menu, undefined while the settings are unread.
  launchDefaults: DevLaunchDefaults | undefined;
  // sessions-live FR-231: « Lancer un dev » on a research answered and not sent yet, with the person's launch choices
  // (none: the dev agent's own); `developingId`: the question on its way, its entries waiting for it.
  onDevelop: (session: Session, launch?: DevLaunch) => void;
  developingId: string | null;
  // sessions-live FR-117: « Oui, commit » sent as the session's reply, absent while the CLI mode is off; `replyingId`: the
  // session whose reply is on its way, one at a time on the page.
  onYesCommit?: (session: Session) => void;
  // sessions-live FR-125, FR-142: a reply sent in one click from the detail's action bar, its outcome in a toast.
  onQuickReply: (session: Session, prompt: string) => void;
  replyingId: string | null;
  // sessions-live FR-126: « Répondre » on a row, a card or a sub-session line.
  inlineReply: InlineReply;
  // sessions-live FR-245: « Lancer une relecture guidée », the session opened on it; `guidedLaunchingId`: the one on its way.
  onGuidedReview: (session: Session) => void;
  guidedLaunchingId: string | null;
  // sessions-live FR-64: « Arrêter », on a CLI session.
  onStop: (session: Session) => void;
  onArchive: (session: Session) => void;
  onUnarchive: (id: string) => void;
  // FR-182: archived and started again on the current plugins.
  onRecreate: (session: Session, mode: RecreateMode) => void;
  // Whether the session's stop, archive or recreation runs: its « Arrêter », « Archiver » and « Recréer » wait for it (a stop
  // takes up to 30 s, a continuation up to 5 min).
  isBusy: (id: string) => boolean;
  // sessions-live FR-253: « Ajouter une note » or « Modifier la note », and « Supprimer la note ».
  onNote: (session: Session) => void;
  onClearNote: (session: Session) => void;
  // sessions-live FR-87, FR-88: « Renommer », and the copies of « Plus d'actions ».
  onRename: (session: Session) => void;
  onCopyResume: (session: Session) => void;
  onCopyId: (session: Pick<Session, "id">) => void;
  // sessions-live FR-42: the pins, kept by Selo Ops.
  flags: SessionFlags;
  // sessions-live FR-100: the bug monitor's session and its open bugs, null at 0.
  monitorBugs: MonitorBugs | null;
  // sessions-live FR-103: the agents' switch and reset, on their rows.
  agents: AgentActions;
  // sessions-live FR-156: a landing session's worktrees as its sub-rows show them; FR-157: the running landing of a work's row.
  landingWorksOf: (s: Session) => WorkView[];
  mergeHintOf: (s: Session) => MergeHintOf;
  // sessions-live FR-168: an open question sheet's counts on its session's row and card.
  sheetChips: (s: Session) => ReactNode;
}

type MergeHintOf = ReturnType<typeof mergeHintOf>;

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
// going on while a sibling follows; `isElbow` false, the lines alone, across a row's fold.
function TreeLines({ depth, guide, isElbow = true }: { depth: number; guide: TreeGuide | undefined; isElbow?: boolean }) {
  if (depth === 0 || guide === undefined) return null;
  const level = Math.min(depth, 3) - 1;
  return (
    <span className={styles.guides} aria-hidden="true">
      {guide.openLevels.map((isOpenLevel, k) => isOpenLevel && <span key={k} className={styles.guide} style={{ "--level": k } as CSSProperties} />)}
      {!guide.isLast && <span className={styles.guide} style={{ "--level": level } as CSSProperties} />}
      {isElbow && <span className={styles.elbow} style={{ "--level": level } as CSSProperties} />}
    </span>
  );
}

// sessions-live FR-11: a row per session, each tree (FR-91) on one card; FR-82: the row laid out by the list's width.
export function SessionList({
  sessions,
  projectName,
  now,
  selectedId,
  pluginMarks,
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
  // sessions-live FR-39: the sessions marked by their selo plugins' versions.
  pluginMarks: ReadonlyMap<string, PluginMark>;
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
  const guides = treeGuides(sessions, depthOf);
  const row = (s: Session) => {
    const works = s.isLanding ? actions.landingWorksOf(s) : [];
    const hint = actions.mergeHintOf(s);
    const tint = !isTodo(s) ? "" : s.state === "stopped" ? styles.danger : styles.warn;
    const isPickable = pickedIds !== null && s.canArchive;
    const isPicked = isPickable && pickedIds.has(s.id);
    const { depth, childCount, archivedCount, style } = treeOf(s, tree);
    // FR-91: a child's project shows when it differs from its parent's (a research under its line, FR-137, may have none here).
    const isProjectShown = showProject || (depth > 0 && s.parentId !== null && projectOf.has(s.parentId) && projectOf.get(s.parentId) !== s.projectId);
    return (
      <Fragment key={s.id}>
        <div style={style} data-menu={s.id} data-menu-place="row" className={`${styles.row} ${tint} ${agentClassOf(s, styles)} ${s.id === selectedId ? styles.selected : ""} ${isOpen(s) ? "" : styles.dim} ${depth > 0 ? styles.child : ""} ${guides.get(s.id)?.hasChildShown ? styles.parentOpen : ""}`}>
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
            <span className={styles.request} title={[...new Set([fullTitleOf(s) ?? "", requestText(s)])].filter(Boolean).join("\n")}>
              {/* sessions-live FR-39: the title cut, never its plugin badge. */}
              <span className={styles.requestText}>
                <AgentMark session={s} />
                {s.title}
              </span>
              <PluginBadge mark={pluginMarks.get(s.id)} />
            </span>
            {/* sessions-live FR-228: on a line of its own, never cut with the title. */}
            {guidedChipOf(s) !== null && (
              <span className={styles.guided}>
                <GuidedChip session={s} />
              </span>
            )}
            <RowContext session={s} titleOf={actions.titleOf} lead={hint && <MergeHint hint={hint} onOpen={actions.onOpen} />} tail={<span className={styles.elapsedCompact}><ElapsedTime session={s} now={now} /></span>} />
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
              <span className={styles.elapsed}>
                <ElapsedTime session={s} now={now} />
              </span>
            </span>
            <span className={styles.age}>
              {actions.sheetChips(s)}
              <BugCountChip session={s} monitorBugs={actions.monitorBugs} />
              {actions.flags.isPinned(s) && (
                <span className={styles.pinMark} title={t(isAlwaysPinned(s) ? "sessions.row.alwaysPinned" : "sessions.row.pinned")}>
                  <PinIcon isFilled />
                </span>
              )}
              {works.length > 0 && <LandingProgress works={works} />}
              <AgeLabel session={s} now={now} />
            </span>
          </button>
          {/* Out of the button, so that the row's buttons stay centred on its lines; a click still opens the session. */}
          {s.note && (
            <div className={styles.note} onClick={() => actions.onOpen(s.id)}>
              <NoteText note={s.note} isCut />
            </div>
          )}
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
        {tree && (childCount > 0 || archivedCount > 0 || works.length > 0) && (
          <div className={styles.foldRow}>
            <TreeLines depth={depth} guide={guides.get(s.id)} isElbow={false} />
            <FoldButton
              count={childCount}
              worksCount={works.length}
              depth={depth}
              isFolded={tree.foldedIds.has(s.id)}
              onToggle={() => tree.onFold(s.id)}
              archivedCount={archivedCount}
              isArchivedShown={tree.archivedShownIds.has(s.id)}
              onToggleArchived={() => tree.onShowArchived(s.id)}
            />
          </div>
        )}
        {/* FR-156: a landing's worktrees, a sub-row each under its row, folded with its chevron (FR-91). */}
        {works.length > 0 && !tree?.foldedIds.has(s.id) && <WorkRows works={works} now={now} onOpen={actions.onOpen} depth={depth} reply={{ landingId: s.id, inline: actions.inlineReply }} />}
      </Fragment>
    );
  };
  // FR-103: the agents' rows, with a session shown or not, in their order, before the other trees.
  const items = [
    ...agentRows.map((e) => ({ rank: AGENT_ORDER.indexOf(e.agent.kind), node: <AgentRow key={`${e.agent.targetId} ${e.agent.kind}`} entry={e} name={agentName(projectName(e.agent.projectId), e.agent.kind)} now={now} actions={actions} /> })),
    ...treeCards(sessions, depthOf).map((card) => ({
      rank: agentRankOf(card[0]!),
      node: (
        // FR-137: one key for the card under a category line, so that a new first row never remounts it.
        <li key={depthOf(card[0]!.id) > 0 ? "line" : card[0]!.id} className={styles.card}>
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
      <div data-menu={agentKeyOf(agent)} className={`${styles.row} ${styles.agentRow} ${agentKindClass(agent.kind, styles)} ${entry.isTodo ? styles.warn : styles.dim}`}>
        <button type="button" className={styles.main} disabled={!canOpenAgent(agent)} onClick={() => actions.agents.onOpen(agent)}>
          <span className={styles.dot} role="img" aria-label={label} title={label}>
            <StatusDot tone={tone} />
          </span>
          <span className={styles.badge}>
            <AgentStateLabel label={label} tone={tone} />
          </span>
          <span className={styles.request}>
            <span className={styles.requestText}>
              <span className={styles.agentIcon}>
                <AgentIcon kind={agent.kind} />
              </span>
              {name}
            </span>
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
        <span className={`${styles.actions} ${styles.agentActions}`}>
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

// sessions-live FR-11: the buttons that close a row; FR-82: from 900 px of list only, but an agent's switch, « ⋯ »
// and « Ouvrir », below it over the age on hover or focus (FR-103).
function RowActions({ session: s, actions }: { session: Session; actions: SessionActions }) {
  const agent = agentOf(s, actions.agents.agents);
  return (
    <span className={`${styles.actions} ${agent ? styles.agentActions : ""}`}>
      {agent && <AgentButtons agent={agent} actions={actions.agents} />}
      <span className={styles.wide}>
        <NextButton session={s} onCopy={actions.onCopyNext} onStart={actions.onStartNext} />
        <InlineReplyButton session={s} place="row" reply={actions.inlineReply} />
        <PinButton session={s} flags={actions.flags} />
        <IconButton label={t("sessions.actions.rename")} onClick={() => actions.onRename(s)}>
          <RenameIcon />
        </IconButton>
      </span>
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
// FR-157: `lead`, the merge hint of a work's row, first; FR-82: `tail`, the working time of the compact row, last.
function RowContext({ session, titleOf, lead, tail }: { session: Session; titleOf: SessionActions["titleOf"]; lead?: ReactNode; tail: ReactNode }) {
  // FR-178: a sub-session's « Job done » in place of its orchestrator's turn.
  const ending = session.parentId === null ? null : endingText(session);
  if (ending !== null) {
    return (
      <span className={`${styles.context} ${styles.calm}`}>
        {lead}
        <span className={styles.text} title={ending}>
          {ending}
        </span>
        {tail}
      </span>
    );
  }
  const context = rowContext(session, titleOf);
  if (context.kind === "awaited") {
    const { kind, text } = context.awaited;
    return (
      <span className={`${styles.context} ${kind === "error" ? styles.dangerText : styles.warnText}`}>
        {lead}
        <AwaitedIcon kind={kind} />
        <span className={styles.text}>{text}</span>
        {tail}
      </span>
    );
  }
  if (context.kind === "next") {
    return (
      <span className={styles.context}>
        {lead}
        <span className={styles.chip}>
          <PromptIcon />
          <span className={styles.text}>{context.command}</span>
        </span>
        {tail}
      </span>
    );
  }
  return (
    <span className={`${styles.context} ${styles.calm}`}>
      {lead}
      {context.kind === "step" && <span className={styles.text}>{context.text}</span>}
      {tail}
    </span>
  );
}

// sessions-live FR-52, FR-159: a fir tree for a worktree's session, muted and struck once the worktree is removed, its
// card (state, name, branch, folder) shown on hover, on the row's or card's keyboard focus, or on a tap of the tree,
// which then does not open the detail.
export function WorktreeMark({ session }: { session: Session }) {
  const [isShown, setShown] = useState(false);
  const name = worktreeOf(session.folder);
  if (name === null) return null;
  const state = session.worktreeState === null ? null : t(`sessions.worktree.${session.worktreeState}`);
  const label = session.branch ? t("sessions.worktree.label", { name, branch: session.branch }) : t("sessions.worktree.name", { name });
  const toggle = (e: MouseEvent) => {
    e.stopPropagation();
    setShown((shown) => !shown);
  };
  return (
    <>
      <span
        data-worktree-tree
        className={`${styles.tree} ${session.worktreeState === "removed" ? styles.treeRemoved : ""} ${isShown ? styles.treeShown : ""}`}
        onClick={toggle}
        onMouseLeave={() => setShown(false)}
      >
        <span role="img" aria-label={state === null ? label : `${state}, ${label}`} className={styles.treeIcon}>
          <TreeIcon />
        </span>
        <span className={styles.treeTip} data-worktree-tip aria-hidden="true">
          {state !== null && <span>{state}</span>}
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
