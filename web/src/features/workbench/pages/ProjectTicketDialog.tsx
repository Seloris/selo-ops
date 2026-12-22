import { t } from "../../../shared/lib/i18n/index.ts";
import type { ToastTone } from "../../../shared/ui/Toast.tsx";
import { useProjectsQuery } from "../../projects/data/useProjectsQuery.ts";
import { uploadAttachment } from "../../sessions/data/uploadAttachment.ts";
import { useSessionsQuery } from "../../sessions/data/useSessionsQuery.ts";
import { agentName } from "../../sessions/ui/agentsStrip.ts";
import { useCliLaunchQuery } from "../../settings/data/useCliLaunchQuery.ts";
import { useProjectSettingsQuery } from "../../settings/data/useProjectSettingsQuery.ts";
import { newSessionBlock } from "../../settings/ui/settingsForm.ts";
import { devLaunchDefaultsOf } from "../ui/devLaunch.ts";
import { NewTicketDialog } from "../ui/NewTicketDialog.tsx";
import { freeQaBlock } from "../ui/qaView.ts";
import { errorText } from "../ui/workbenchView.ts";
import { codeOf, useTicketCreation } from "./useTicketCreation.ts";

// `sessions-live` FR-12, `workbench` FR-46: a project's « Nouveau ticket » window outside its Dashboard Projet, the ticket
// created in « À trier »; `onCreated` opens its detail, `freeSession` the « Nouvelle session » window instead.
export function ProjectTicketDialog({
  projectId,
  freeSession,
  onCreated,
  onToast,
  onClose,
}: {
  projectId: string;
  freeSession: { block: string | null; onOpen(text: string): void };
  onCreated(id: number): void;
  onToast(title: string, tone: ToastTone): void;
  onClose(): void;
}) {
  const projects = useProjectsQuery();
  const sessions = useSessionsQuery();
  const cliLaunch = useCliLaunchQuery();
  const settings = useProjectSettingsQuery(projectId);
  const project = projects.data?.projects.find((p) => p.id === projectId) ?? null;
  const name = project?.name ?? "";
  const { createTicket, create, suggest } = useTicketCreation(projectId, name, onToast);
  // `ticket` BR-06: no dev agent recorded, no launch; undefined while the sessions are not read yet.
  const devAgentId = sessions.data === undefined ? undefined : (sessions.data.agents.find((a) => a.targetId === projectId && a.kind === "devAgent")?.sessionId ?? null);
  return (
    <NewTicketDialog
      initial={{ text: "", draft: null }}
      status="new"
      model={cliLaunch.data?.seloOps.ticketModel ?? "haiku"}
      isPending={createTicket.isPending}
      error={createTicket.isError ? errorText(codeOf(createTicket.error)) : null}
      launchBlock={devAgentId === null ? t("workbench.ticket.noDevAgent", { project: name }) : null}
      orchestratorBlock={freeQaBlock(newSessionBlock(cliLaunch.data, cliLaunch.isError || cliLaunch.failureCount > 0))}
      project={name}
      launchDefaults={devLaunchDefaultsOf(cliLaunch.data)}
      checkoutBranch={project?.baseBranch ?? project?.branch ?? undefined}
      isTestQueueOn={settings.data?.isTestQueueOn === true}
      agent={agentName(name, "devAgent")}
      onSuggest={suggest}
      onCreate={(input, then) => create(input, then, onCreated)}
      onUpload={(file) => uploadAttachment(file, true)}
      freeSession={freeSession}
      onClose={onClose}
    />
  );
}
