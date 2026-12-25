import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { t } from "../../../shared/lib/i18n/index.ts";
import { readStored } from "../../../shared/lib/storage.ts";
import { AppActionError, useAppActionMutation, useAppsQuery } from "../../apps/data/useApps.ts";
import { actionErrorText, type App } from "../../apps/ui/apps.ts";
import { useDevAgentMutation } from "../../sessions/data/useDevAgentMutation.ts";
import { LaunchFailure } from "../../sessions/data/useLaunchSessionMutation.ts";
import { parsePrefs, PREFS_KEY } from "../../sessions/ui/newSession.ts";
import { projectsKeys } from "../data/projectsKeys.ts";
import { AddProjectFailure, useAddProjectMutation } from "../data/useAddProject.ts";
import { useRemoveSetupMutation, useResumeSetupMutation } from "../data/useProjectSetups.ts";
import { addErrorText } from "../ui/addProject.ts";
import { devAgentErrorText, isListed, resumeErrorText, type ProjectSetup } from "../ui/projectSetup.ts";
import { SetupApps } from "../ui/SetupApps.tsx";
import { SetupGuide } from "../ui/SetupGuide.tsx";

const codeOf = (error: Error) => (error instanceof AddProjectFailure || error instanceof LaunchFailure ? error.code : null);

// projects FR-48: the apps of the project just added, read only once it is listed.
function ProjectSetupApps({ projectId }: { projectId: string }) {
  const query = useAppsQuery();
  const { mutateAsync } = useAppActionMutation();
  const [starting, setStarting] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map());

  const start = async ({ component }: App) => {
    setStarting((now) => new Set(now).add(component));
    setErrors((now) => new Map([...now].filter(([key]) => key !== component)));
    try {
      await mutateAsync({ projectId, component, action: "start" });
    } catch (error) {
      const refusal = error instanceof AppActionError ? error : { code: null, held: null, heldBy: null, message: error instanceof Error ? error.message : "" };
      setErrors((now) => new Map(now).set(component, actionErrorText(refusal)));
    } finally {
      setStarting((now) => new Set([...now].filter((key) => key !== component)));
    }
  };

  return (
    <SetupApps
      apps={query.data?.apps.filter((a) => a.projectId === projectId)}
      readError={query.isError ? query.error.message || t("projects.page.errorUnknown") : null}
      starting={starting}
      errors={errors}
      onStart={(app) => void start(app)}
    />
  );
}

// projects FR-45, FR-46, FR-48: the guide of an add over the projects page, its starts and « Terminer »; once the add is no
// longer followed, the page closes it.
export function ProjectSetupWindow({ setup, off, onClose }: { setup: ProjectSetup; off: string | null; onClose: () => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const resume = useResumeSetupMutation();
  const rescan = useAddProjectMutation();
  const devAgent = useDevAgentMutation();
  const remove = useRemoveSetupMutation();
  const { id, folder, mode, projectId } = setup;

  return (
    <SetupGuide
      setup={setup}
      off={off}
      pending={{ resume: resume.resuming.has(id), rescan: rescan.isPending, devAgent: devAgent.isPending }}
      errors={{
        resume: resume.isError ? resumeErrorText(codeOf(resume.error), resume.error.message) : null,
        rescan: rescan.isError ? addErrorText(codeOf(rescan.error), rescan.error.message) : null,
        devAgent: devAgent.isError ? devAgentErrorText(codeOf(devAgent.error), devAgent.error.message) : null,
      }}
      isRemoving={remove.isPending}
      removeError={remove.isError ? t("projects.setup.removeFailed", { message: remove.error.message || t("projects.page.errorUnknown") }) : null}
      onOpenSession={(sessionId) => void navigate(`/?session=${encodeURIComponent(sessionId)}`)}
      onStart={(action) => {
        if (action === "resume") resume.mutate(id);
        // `project` BR-31: the project already in its mode, so rescanned; sessions-live FR-61: « Mode auto » as last remembered.
        else if (action === "rescan") rescan.mutate({ path: folder, kind: "existing", mode, isAutoMode: parsePrefs(readStored(PREFS_KEY)).isAutoMode });
        else if (projectId !== null) devAgent.mutate(projectId, { onSuccess: () => void queryClient.invalidateQueries({ queryKey: projectsKeys.setups() }) });
      }}
      onFinish={() => remove.mutate(id)}
      onClose={onClose}
    >
      {isListed(setup) && projectId !== null && <ProjectSetupApps projectId={projectId} />}
    </SetupGuide>
  );
}
