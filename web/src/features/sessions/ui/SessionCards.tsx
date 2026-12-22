import type { ReactNode } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { CommandBox } from "../../../shared/ui/CommandBox.tsx";
import { ArchiveIcon, OpenIcon, PromptIcon, RenameIcon, StopIcon, TrashIcon } from "../../../shared/ui/icons.tsx";
import { agentOf, isLaunch, isOpen, isTodo, type Session, type TreeNode } from "../data/sessionView.ts";
import { AgentButtons } from "./AgentControls.tsx";
import { agentClassOf } from "./agentsStrip.ts";
import { PinButton, NotifySwitch, hasNotifySwitch } from "./PinControls.tsx";
import { DevNextButton, LaunchedMark, StartNextButton } from "./NextAction.tsx";
import { isDevCommand, launchedNextOf } from "./nextLaunched.ts";
import { launchChoiceOf } from "./launchChoice.ts";
import { InlineReplyButton, InlineReplyField } from "./InlineReply.tsx";
import { LandingProgress, MergeHint, WorkRows } from "./LandingWorks.tsx";
import { AgeLabel, AgentMark, AwaitedIcon, BaseCheckoutTag, BugCountChip, CommitYesButton, ContextGauge, LandedVersion, ModelTag, NoteText, OriginTag, PickMark, PluginBadge, StateLabel, GuidedChip } from "./SessionBits.tsx";
import { WorktreeMark, type SessionActions } from "./SessionList.tsx";
import { awaitedOf, calmText, closeText, modelText, laneColor, nextCommand, fullTitleOf, requestLineOf, workLabel, type PluginMark } from "./sessionText.ts";
import { exactTokens, formatTokens, totalTokens } from "./usage.ts";
import { workedText } from "./workedTime.ts";
import { childReviewCount } from "./reviewView.ts";
import { FoldButton, SubSessionList } from "./SubSessions.tsx";
import { WaitView } from "./WaitView.tsx";
import styles from "./SessionCards.module.css";

// sessions-live FR-13: a grid of cards with every detail.
export function SessionCards({
  sessions,
  showProject,
  projectName,
  now,
  selectedId,
  nextShown,
  pluginMarks,
  actions,
  pickedIds,
  nodes,
  foldedIds,
  onFold,
  projectLogo,
}: {
  sessions: Session[];
  showProject: boolean;
  projectName: (projectId: string) => string;
  // sessions-live FR-17, FR-120: the project's small logo before its name, on the cards of « Fermées » and « Archivées ».
  projectLogo?: (projectId: string) => ReactNode;
  now: number;
  selectedId: string | null;
  nextShown: Set<string>;
  // sessions-live FR-39: the sessions marked by their selo plugins' versions.
  pluginMarks: ReadonlyMap<string, PluginMark>;
  actions: SessionActions;
  // sessions-live FR-78: in selection mode, the picked sessions; a card that can be archived then toggles on a click.
  pickedIds: ReadonlySet<string> | null;
  // sessions-live FR-91: each session's depth in its tree; a parent's card lists its sub-sessions instead of their cards.
  nodes?: ReadonlyMap<string, TreeNode>;
  // sessions-live FR-91, FR-156: the parents whose sub-sessions or worktrees are folded on their card, and their fold.
  foldedIds?: ReadonlySet<string>;
  onFold?: (id: string) => void;
}) {
  const depthOf = (s: Session) => nodes?.get(s.id)?.depth ?? 0;
  // A root and the rows after it down to the next root: its sub-sessions, depth-first.
  const cards = sessions.flatMap((s, i) => {
    if (depthOf(s) > 0) return [];
    const next = sessions.findIndex((o, j) => j > i && depthOf(o) === 0);
    return [{ s, subSessions: sessions.slice(i + 1, next === -1 ? undefined : next) }];
  });
  return (
    <ul className={styles.grid}>
      {cards.map(({ s, subSessions }) => {
        const works = s.isLanding ? actions.landingWorksOf(s) : [];
        const hint = actions.mergeHintOf(s);
        const awaited = awaitedOf(s);
        const requestLine = requestLineOf(s);
        const worked = workedText(s, now);
        const tint = isTodo(s) ? (s.state === "stopped" ? styles.danger : styles.warn) : "";
        const next = nextCommand(s);
        const launched = next === null ? null : launchedNextOf(s, next);
        const hasNext = next !== null;
        const isNextOpen = hasNext && nextShown.has(s.id);
        const isPickable = pickedIds !== null && s.canArchive;
        const isPicked = isPickable && pickedIds.has(s.id);
        const agent = agentOf(s, actions.agents.agents);
        const isFolded = foldedIds?.has(s.id) ?? false;
        const childCount = nodes?.get(s.id)?.childCount ?? subSessions.length;
        return (
          <li key={s.id} data-menu={s.id} data-menu-place="card" className={`${styles.card} ${tint} ${agentClassOf(s, styles)} ${s.id === selectedId ? styles.selected : ""} ${isOpen(s) ? "" : styles.dim}`}>
            <button
              type="button"
              className={styles.main}
              onClick={() => actions.onOpen(s.id)}
              aria-current={s.id === selectedId || undefined}
              aria-pressed={isPickable ? isPicked : undefined}
            >
              <span className={styles.head}>
                {isPickable && <PickMark isPicked={isPicked} />}
                <StateLabel session={s} />
                {showProject && <span className={styles.meta}>· {projectLogo?.(s.projectId)} {projectName(s.projectId)}</span>}
                <span className={`${styles.meta} ${styles.mono}`}>· <span style={{ color: laneColor(s) }}>{workLabel(s)}</span><LandedVersion session={s} /><ModelTag session={s} /></span>
                <OriginTag session={s} />
                <BaseCheckoutTag session={s} />
                <WorktreeMark session={s} />
                <span className={styles.end}>
                  {hint && <MergeHint hint={hint} onOpen={actions.onOpen} />}
                  {works.length > 0 && <LandingProgress works={works} />}
                  {actions.sheetChips(s)}
                  <BugCountChip session={s} monitorBugs={actions.monitorBugs} />
                  <AgeLabel session={s} now={now} />
                </span>
              </span>
              <span className={styles.request} title={fullTitleOf(s) ?? undefined}>
                <AgentMark session={s} />
                {s.title}
                <PluginBadge mark={pluginMarks.get(s.id)} />
                <GuidedChip session={s} />
              </span>
              {requestLine !== null && <span className={styles.calm}>{t("sessions.rename.request", { request: requestLine })}</span>}
              {s.note && <NoteText note={s.note} isCut />}
              {awaited ? (
                <span className={styles.awaited}>
                  <AwaitedIcon kind={awaited.kind} isMuted={!isTodo(s)} />
                  <span>
                    <b>{awaited.label}</b>{" "}
                    {s.waits.length > 0 ? (
                      // sessions-live FR-73: the whole wait, its controls in the detail only.
                      <span className={styles.waits}>
                        {s.waits.map((w) => (
                          <WaitView key={w.stamp} wait={w} now={now} />
                        ))}
                      </span>
                    ) : (
                      <span className={awaited.isCode ? styles.mono : ""}>{awaited.text}</span>
                    )}
                  </span>
                </span>
              ) : (
                <span className={styles.calm}>{calmText(s)}</span>
              )}
              <span className={styles.facts}>
                <span>{t("sessions.facts.model")}</span>
                <span className={styles.value} title={s.usage ? t("sessions.usage.exact", { count: exactTokens(totalTokens(s.usage.tokens)) }) : undefined}>
                  {modelText(s)}
                </span>
                {s.contextTokens !== null && (
                  <>
                    <span>{t("sessions.facts.context")}</span>
                    <span className={styles.value}>
                      <ContextGauge session={s} label={formatTokens(s.contextTokens)} />
                    </span>
                  </>
                )}
                {worked !== null && (
                  <>
                    <span>{t("sessions.facts.worked")}</span>
                    <span className={`${styles.value} ${styles.worked}`} title={t("sessions.worked.title", { time: worked })}>
                      {worked}
                    </span>
                  </>
                )}
                <span>{t("sessions.facts.permissions")}</span>
                <span className={styles.value}>{s.permissionMode ?? t("sessions.facts.unknown")}</span>
                <span>{t("sessions.facts.close")}</span>
                <span className={styles.value}>{closeText(s)}</span>
              </span>
            </button>
            {/* sessions-live FR-91, FR-156: the chevron folding the card's worktrees and sub-sessions. */}
            {onFold && (works.length > 0 || childCount > 0) && (
              <div className={styles.command}>
                <FoldButton count={childCount} worksCount={works.length} depth={0} isFolded={isFolded} onToggle={() => onFold(s.id)} reviewCount={childReviewCount(subSessions)} />
              </div>
            )}
            {/* sessions-live FR-156: a landing's worktrees, a line each on its card. */}
            {works.length > 0 && !isFolded && (
              <div className={styles.command}>
                <WorkRows works={works} now={now} onOpen={actions.onOpen} isClock={false} reply={{ landingId: s.id, inline: actions.inlineReply }} />
              </div>
            )}
            {subSessions.length > 0 && !isFolded && (
              <div className={styles.command}>
                <SubSessionList sessions={subSessions} now={now} depths={new Map(subSessions.map((c) => [c.id, depthOf(c) - 1]))} onOpen={actions.onOpen} onYes={actions.onYesCommit} busyId={actions.replyingId} reply={actions.inlineReply} worksOf={actions.landingWorksOf} />
              </div>
            )}
            {hasNotifySwitch(s, actions.flags) && (
              <div className={styles.command}>
                <NotifySwitch session={s} flags={actions.flags} />
              </div>
            )}
            {isNextOpen && next && (
              <div className={styles.command}>
                <CommandBox command={next} copyLabel={t("sessions.actions.copy")} onCopy={() => actions.onCopyNext(s)}>
                  {actions.onStartNext &&
                    (isDevCommand(next) ? (
                      <DevNextButton
                        command={next}
                        choice={launchChoiceOf(s, true, actions.parentOf(s)) ?? { place: "new", hereReason: null }}
                        defaults={actions.launchDefaults}
                        isPending={false}
                        onLaunch={(place, launch) => actions.onStartNext?.(s, next, place, launch)}
                      />
                    ) : (
                      <StartNextButton onClick={() => actions.onStartNext?.(s)} />
                    ))}
                </CommandBox>
                {launched && <LaunchedMark launch={launched} now={now} />}
              </div>
            )}
            <div className={styles.foot}>
              {/* sessions-live FR-80: a launch the export has not seen yet offers only « Arrêter ». */}
              {!isLaunch(s) && (
                <>
                  <CommitYesButton session={s} onYes={actions.onYesCommit} busyId={actions.replyingId} />
                  <InlineReplyButton session={s} place="card" reply={actions.inlineReply} />
                  <Button variant="primary" size="sm" title={t("sessions.actions.open")} onClick={() => actions.onResume(s)}>
                    <OpenIcon />
                    {t("sessions.actions.openShort")}
                  </Button>
                  {hasNext && (
                    <Button size="sm" aria-expanded={isNextOpen} onClick={() => actions.onToggleNext(s.id)}>
                      <PromptIcon />
                      {t("sessions.actions.next")}
                    </Button>
                  )}
                  <Button size="sm" onClick={() => actions.onRename(s)}>
                    <RenameIcon />
                    {t("sessions.actions.rename")}
                  </Button>
                  {s.note && (
                    <Button size="sm" onClick={() => actions.onClearNote(s)}>
                      <TrashIcon />
                      {t("sessions.note.clearLong")}
                    </Button>
                  )}
                  <PinButton session={s} flags={actions.flags} />
                  {agent && <AgentButtons agent={agent} actions={actions.agents} />}
                </>
              )}
              {s.canStop && (
                <Button size="sm" disabled={actions.isBusy(s.id)} onClick={() => actions.onStop(s)}>
                  <StopIcon />
                  {t("sessions.actions.stop")}
                </Button>
              )}
              {s.canArchive && (
                <span className={styles.push}>
                  <Button size="sm" disabled={actions.isBusy(s.id)} onClick={() => actions.onArchive(s)}>
                    <ArchiveIcon />
                    {t("sessions.actions.archive")}
                  </Button>
                </span>
              )}
            </div>
            <InlineReplyField session={s} place="card" reply={actions.inlineReply} />
          </li>
        );
      })}
    </ul>
  );
}
