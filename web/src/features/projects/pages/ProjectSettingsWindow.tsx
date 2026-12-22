import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useNavigate } from "react-router";
import { copyText } from "../../../shared/lib/clipboard.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { useProjectLogosQuery } from "../../sessions/data/useProjectLogosQuery.ts";
import { LogoTile } from "../../sessions/ui/ProjectLogo.tsx";
import { logoOf } from "../../sessions/ui/projectLogo.ts";
import { useCliLaunchQuery } from "../../settings/data/useCliLaunchQuery.ts";
import { developedOf, updateSessionOf, usePluginVersionsQuery } from "../../settings/data/usePluginVersionsQuery.ts";
import { useProjectSettingsQuery } from "../../settings/data/useProjectSettingsQuery.ts";
import { ProjectSettingsFailure, useSaveProjectSettingsMutation, type ProjectSettingChanges } from "../../settings/data/useSaveProjectSettingsMutation.ts";
import { newSessionBlock } from "../../settings/ui/settingsForm.ts";
import { useBaseBranchQuery, useSaveBaseBranchMutation, WorkbenchFailure } from "../../workbench/data/useWorkbench.ts";
import { projectsKeys } from "../data/projectsKeys.ts";
import { useSeloUpdate } from "../data/useSeloUpdate.ts";
import { useSettingsOverviewQuery } from "../data/useSettingsOverviewQuery.ts";
import { ProjectSettingsDialog } from "../ui/ProjectSettingsDialog.tsx";
import { baseBranchErrorText, settingsErrorText } from "../ui/projectSettings.ts";
import { ProjectToast, type ToastState } from "../ui/ProjectToast.tsx";
import { seloUpdateView, updateToastOf } from "../ui/seloUpdate.ts";

const codeOf = (error: Error) => (error instanceof WorkbenchFailure ? error.code : null);

// projects FR-31: « Réglages du projet » of a project, over whatever page opened it (the projects page, Sessions live's
// « Réglages », `sessions-live` FR-232), its reads and saves, and its toast over it.
export function ProjectSettingsWindow({ project, onClose }: { project: { id: string; name: string; root: string }; onClose: () => void }) {
  const queryClient = useQueryClient();
  const overview = useSettingsOverviewQuery(project.id);
  const settings = useProjectSettingsQuery(project.id);
  const saveSettings = useSaveProjectSettingsMutation();
  const baseBranch = useBaseBranchQuery(project.id, true);
  const saveBaseBranch = useSaveBaseBranchMutation(project.id);
  const logos = useProjectLogosQuery();
  // projects FR-32: the developed selo-flow (`project` BR-38), the same cache as « Réglages ».
  const pluginVersions = usePluginVersionsQuery();
  // projects FR-41: the project's update (`project` BR-44).
  const cliLaunch = useCliLaunchQuery();
  const updates = useSeloUpdate();
  const navigate = useNavigate();
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastId = useRef(0);
  const showToast = (title: string, more: Pick<ToastState, "tone" | "sessionId"> = {}) => {
    toastId.current += 1;
    setToast({ id: toastId.current, title, ...more });
  };

  const onSaveSettings = (changes: ProjectSettingChanges) =>
    saveSettings.mutate(
      { projectId: project.id, changes },
      {
        onSuccess: () => {
          showToast(t("projects.settings.saved"));
          // Place B's state (FR-38): the file may have just been written.
          void queryClient.invalidateQueries({ queryKey: projectsKeys.settingsOverview(project.id) });
        },
      },
    );

  return (
    <ProjectSettingsDialog
      projectName={project.name}
      root={project.root}
      logo={<LogoTile logo={logoOf(project.name, logos.data?.[project.id])} size="xs" />}
      state={{ overview: overview.data, error: overview.isError ? overview.error.message : null }}
      selo={{
        settings: settings.data,
        error: settings.isError ? settings.error.message : null,
        saving: saveSettings.isPending ? saveSettings.variables.changes : undefined,
        saveError: saveSettings.isError ? { message: settingsErrorText(saveSettings.error instanceof ProjectSettingsFailure ? saveSettings.error.code : null, saveSettings.error.message), isChoice: saveSettings.variables.changes.choice !== undefined } : null,
        onSave: onSaveSettings,
      }}
      baseBranch={{
        data: baseBranch.data,
        readError: baseBranch.isError ? baseBranchErrorText(codeOf(baseBranch.error)) : null,
        saving: saveBaseBranch.isPending ? saveBaseBranch.variables : undefined,
        saveError: saveBaseBranch.isError ? baseBranchErrorText(codeOf(saveBaseBranch.error)) : null,
        onSave: (branch) => saveBaseBranch.mutate(branch, { onSuccess: () => showToast(t("projects.repo.saved", { branch })) }),
      }}
      developedFlow={developedOf(pluginVersions.data, "selo-flow")}
      update={{
        view: seloUpdateView({
          sessionId: updateSessionOf(pluginVersions.data, project.id),
          isStarting: updates.starting.has(project.id),
          block: newSessionBlock(cliLaunch.data, cliLaunch.isError || cliLaunch.failureCount > 0),
        }),
        onStart: () =>
          void updates.start(project.id).then((outcome) => {
            const { title, ...more } = updateToastOf(project.name, outcome);
            showToast(title, more);
          }),
      }}
      onCopy={(text) => void copyText(text).then((isCopied) => showToast(t(isCopied ? "projects.toast.copied" : "projects.toast.copyBlocked")))}
      onClose={onClose}
    >
      {/* Over the window: the page under it is out of reach while it is open. */}
      {toast && (
        <ProjectToast
          key={toast.id}
          toast={toast}
          onOpenSession={(id) => {
            onClose();
            void navigate(`/?session=${encodeURIComponent(id)}`);
          }}
          onClose={() => setToast(null)}
        />
      )}
    </ProjectSettingsDialog>
  );
}
