import { t } from "../../../shared/lib/i18n/index.ts";
import type { ToastTone } from "../../../shared/ui/Toast.tsx";
import { agentName } from "../../sessions/ui/agentsStrip.ts";
import { useCreateTicketMutation, useLaunchTicketMutation, useResearchTicketMutation, useSuggestTicketMutation } from "../data/useTickets.ts";
import { WorkbenchFailure } from "../data/useWorkbench.ts";
import type { DevLaunch } from "../ui/devLaunch.ts";
import type { CreateThen, NewTicket } from "../ui/NewTicketDialog.tsx";
import { errorText } from "../ui/workbenchView.ts";

export const codeOf = (error: Error | null) => (error instanceof WorkbenchFailure ? error.code : null);

// `workbench` FR-37, FR-46, FR-47, FR-49: a project's ticket created, then launched or deepened at once when asked, each said
// in a toast; shared by the Dashboard Projet and a project block's « + » of Sessions live (`sessions-live` FR-12).
export function useTicketCreation(projectId: string, projectName: string, showToast: (title: string, tone: ToastTone) => void) {
  const createTicket = useCreateTicketMutation(projectId);
  const launchTicket = useLaunchTicketMutation(projectId);
  const researchTicket = useResearchTicketMutation(projectId);
  const suggestTicket = useSuggestTicketMutation(projectId);
  // Promises, not mutate's callbacks: their toast still shows once the window that created the ticket is gone.
  // `ticket` BR-06: handed to the dev agent, said in a toast; a refusal worded by its code.
  // `ticket` BR-24: `mode` "orchestrator", to an orchestrator Selo Ops starts.
  // `ticket` BR-31: `isTested`, « Passer par la file de test » once changed.
  const sendTicket = (id: number, launch?: DevLaunch, mode?: "orchestrator", isTested?: boolean) =>
    void launchTicket.mutateAsync({ ticketId: id, launch, mode, isTested }).then(
      () => showToast(t(mode === "orchestrator" ? "workbench.ticket.orchestratorToast" : "workbench.ticket.launchToast", { id }), "done"),
      (error: Error) => showToast(t("workbench.ticket.launchFailed", { reason: errorText(codeOf(error), error.message) }), "danger"),
    );
  // `ticket` BR-10: a research of its own on the idea.
  const deepen = (id: number) =>
    void researchTicket.mutateAsync(id).then(
      () => showToast(t("sessions.toast.researchLaunched", { label: agentName(projectName, "researcher") }), "done"),
      (error: Error) => showToast(t("workbench.ticket.researchFailed", { reason: errorText(codeOf(error)) }), "danger"),
    );
  // Created: `onCreated` first (the window closes, the detail opens), then its toast and what was asked at once.
  const create = (input: NewTicket, then: CreateThen, onCreated: (id: number) => void) =>
    // A refusal shows in the window through `createTicket.error`.
    void createTicket.mutateAsync(input).then(
      (ticket) => {
        onCreated(ticket.id);
        showToast(t("workbench.ticket.createdToast", { id: ticket.id }), "done");
        if (then.launch) sendTicket(ticket.id, then.choices, then.mode, then.isTested);
        if (then.research) deepen(ticket.id);
      },
      () => undefined,
    );
  // FR-47, `ticket` BR-03: the suggestion, or the refusal's words for the manual entry.
  const suggest = (text: string, attachments?: string[]) =>
    suggestTicket.mutateAsync({ text, ...(attachments === undefined ? {} : { attachments }) }).catch((error: Error) => {
      throw new Error(errorText(codeOf(error)));
    });
  return { createTicket, launchTicket, researchTicket, sendTicket, deepen, create, suggest };
}
