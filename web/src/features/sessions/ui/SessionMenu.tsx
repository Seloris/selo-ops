import { Fragment, useState, type ReactNode } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { ContextMenu, DropdownItem, DropdownSeparator } from "../../../shared/ui/Dropdown.tsx";
import { ArchiveIcon, ChatIcon, CodeIcon, CopyIcon, EyeIcon, NoteIcon, OpenIcon, PinIcon, PlusIcon, PromptIcon, RefreshIcon, RenameIcon, TrashIcon, UnarchiveIcon } from "../../../shared/ui/icons.tsx";
import type { Agent, Session } from "../data/sessionView.ts";
import { AgentMenuItems, AgentResetConfirm } from "./AgentControls.tsx";
import { replyKeyOf, type ReplyPlace } from "./InlineReply.tsx";
import { guidedBlockText } from "./guidedView.ts";
import { launchedNextOf } from "./nextLaunched.ts";
import { replyBlockText } from "./reply.ts";
import { sessionMenuOf, type SessionMenuAction } from "./sessionMenu.ts";
import type { SessionActions } from "./SessionList.tsx";
import { atRef } from "./sessionRefs.ts";
import { nextCommand, resumeCommand } from "./sessionText.ts";
import type { RowMenu } from "./useRowMenu.ts";

// sessions-live FR-165: the context menu of a session's row or card, at the pointer, each item acting as its button does;
// an agent's holds its « ⋯ » (FR-103) instead (`isAgentBusy`: but while its switch or reset runs) and `agentSessionId`'s copy.
export function SessionMenu({
  menu,
  session,
  agent,
  isAgentBusy,
  agentSessionId,
  isOutdated,
  actions,
  onAddSubSession,
  onClose,
}: {
  menu: RowMenu;
  session: Session | undefined;
  agent: Agent | undefined;
  isAgentBusy: boolean;
  agentSessionId: string | null;
  // FR-39: using a selo plugin « En retard ».
  isOutdated: boolean;
  actions: SessionActions;
  // FR-102: « Ajouter une sous-session » of the dev agent's session, undefined when it is not offered.
  onAddSubSession: (() => void) | undefined;
  onClose: () => void;
}) {
  const [moreRef] = useState(() => ({ current: menu.row.querySelector<HTMLElement>("[data-agent-more]") ?? menu.row }));
  const [isAskingReset, setAskingReset] = useState(false);
  if (agent && isAskingReset) return <AgentResetConfirm agent={agent} actions={actions.agents} returnTo={moreRef} onDone={onClose} />;

  const close = () => {
    // A refresh may have moved the row to another block: the same one, drawn again.
    const { menu: id, menuPlace } = menu.row.dataset;
    const row = menu.row.isConnected ? menu.row : [...document.querySelectorAll<HTMLElement>("[data-menu]")].find((r) => r.dataset.menu === id && r.dataset.menuPlace === menuPlace);
    const main = row?.matches("button") ? row : row?.querySelector<HTMLElement>("button:not(:disabled)");
    main?.focus({ preventScroll: true });
    onClose();
  };
  // The focus goes back first, so that a window or a field the action opens takes it from the row.
  const pick = (action: () => void) => () => {
    close();
    action();
  };

  const item = (action: SessionMenuAction, s: Session): ReactNode => {
    switch (action) {
      case "next": {
        const command = nextCommand(s) ?? "";
        const label = t(launchedNextOf(s, command) ? "sessions.launched.rowLabel" : "sessions.actions.next");
        return <DropdownItem key={action} icon={<PromptIcon />} label={label} hint={command} onSelect={pick(() => (actions.onStartNext ?? actions.onCopyNext)(s))} />;
      }
      case "develop":
        // FR-231: the dev agent's own launch choices, as the button's main part.
        return <DropdownItem key={action} icon={<CodeIcon />} label={t("projects.questions.develop")} disabled={actions.developingId !== null && actions.developingId === s.researchQuestion?.id} onSelect={pick(() => actions.onDevelop(s))} />;
      case "reply": {
        const key = replyKeyOf((menu.row.dataset.menuPlace ?? "row") as ReplyPlace, s);
        // As its button, still folding a field left open.
        const reason = actions.inlineReply.openKey === key ? null : replyBlockText(s.replyBlock);
        return <DropdownItem key={action} icon={<ChatIcon />} label={t("sessions.reply.inline")} hint={reason} disabled={reason !== null} onSelect={pick(() => actions.inlineReply.onToggle(key))} />;
      }
      case "pin": {
        const isPinned = actions.flags.isFlagged(s.id);
        return <DropdownItem key={action} icon={<PinIcon isFilled={isPinned} />} label={t(isPinned ? "sessions.actions.unpin" : "sessions.actions.pin")} onSelect={pick(() => actions.flags.toggleFlag(s.id))} />;
      }
      case "rename":
        return <DropdownItem key={action} icon={<RenameIcon />} label={t("sessions.actions.rename")} onSelect={pick(() => actions.onRename(s))} />;
      case "note":
        return <DropdownItem key={action} icon={<NoteIcon />} label={t(s.note ? "sessions.note.edit" : "sessions.note.add")} onSelect={pick(() => actions.onNote(s))} />;
      case "clearNote":
        return <DropdownItem key={action} icon={<TrashIcon />} label={t("sessions.note.clearLong")} onSelect={pick(() => actions.onClearNote(s))} />;
      case "open":
        return <DropdownItem key={action} icon={<OpenIcon />} label={t("sessions.actions.open")} onSelect={pick(() => actions.onResume(s))} />;
      case "copyId":
        return <DropdownItem key={action} icon={<CopyIcon />} label={t("sessions.actions.copyId")} hint={atRef(s.id)} onSelect={pick(() => actions.onCopyId(s))} />;
      case "copyResume":
        return <DropdownItem key={action} icon={<CopyIcon />} label={t("sessions.more.copyResume")} hint={resumeCommand(s)} onSelect={pick(() => actions.onCopyResume(s))} />;
      case "recreate":
        return <DropdownItem key={action} icon={<RefreshIcon />} label={t("sessions.actions.recreate")} disabled={actions.isBusy(s.id)} onSelect={pick(() => actions.onRecreate(s, "rerun"))} />;
      case "recreateContinue": {
        // FR-184: the handover needs a turn of the old session, so FR-127's reason holds it as it holds a reply.
        const reason = replyBlockText(s.replyBlock);
        return <DropdownItem key={action} icon={<RefreshIcon />} label={t("sessions.actions.recreateContinue")} hint={reason} disabled={reason !== null || actions.isBusy(s.id)} onSelect={pick(() => actions.onRecreate(s, "continue"))} />;
      }
      case "guidedReview": {
        const reason = guidedBlockText(s.guidedLaunch?.block ?? null);
        return <DropdownItem key={action} icon={<EyeIcon />} label={t("sessions.actions.guidedReview")} hint={reason} disabled={reason !== null || actions.guidedLaunchingId === s.id} onSelect={pick(() => actions.onGuidedReview(s))} />;
      }
      case "archive":
        return <DropdownItem key={action} icon={<ArchiveIcon />} label={t("sessions.actions.archive")} disabled={actions.isBusy(s.id)} onSelect={pick(() => actions.onArchive(s))} />;
      case "unarchive":
        return <DropdownItem key={action} icon={<UnarchiveIcon />} label={t("sessions.actions.unarchive")} onSelect={pick(() => actions.onUnarchive(s.id))} />;
    }
  };

  return (
    <ContextMenu x={menu.x} y={menu.y} closeLabel={t("sessions.more.close")} panelLabel={t("sessions.actions.more")} onClose={close}>
      {agent ? (
        <>
          {!isAgentBusy && onAddSubSession && (
            <>
              <DropdownItem icon={<PlusIcon />} label={t("sessions.actions.addSubSession")} hint={actions.agents.off} disabled={actions.agents.off !== null} onSelect={pick(onAddSubSession)} />
              <DropdownSeparator />
            </>
          )}
          {!isAgentBusy && <AgentMenuItems agent={agent} actions={actions.agents} onDone={close} onAskReset={() => setAskingReset(true)} />}
          {!isAgentBusy && agentSessionId !== null && <DropdownSeparator />}
          {agentSessionId !== null && <DropdownItem icon={<CopyIcon />} label={t("sessions.actions.copyId")} hint={atRef(agentSessionId)} onSelect={pick(() => actions.onCopyId({ id: agentSessionId }))} />}
        </>
      ) : (
        session &&
        sessionMenuOf(session, isOutdated).map((group, i) => (
          <Fragment key={group[0]}>
            {i > 0 && <DropdownSeparator />}
            {group.map((action) => item(action, session))}
          </Fragment>
        ))
      )}
    </ContextMenu>
  );
}
