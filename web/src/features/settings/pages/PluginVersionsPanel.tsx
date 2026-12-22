import { useRef, useState } from "react";
import { useNavigate } from "react-router";
import { copyText } from "../../../shared/lib/clipboard.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { useSeloUpdate } from "../../projects/data/useSeloUpdate.ts";
import { ProjectToast, type ToastState } from "../../projects/ui/ProjectToast.tsx";
import { refusalsAfter, seloUpdateView, updateToastOf, type UpdateOutcome } from "../../projects/ui/seloUpdate.ts";
import { useCliLaunchQuery } from "../data/useCliLaunchQuery.ts";
import { usePluginVersionsQuery } from "../data/usePluginVersionsQuery.ts";
import { PluginVersionsSection } from "../ui/PluginVersionsSection.tsx";
import { newSessionBlock } from "../ui/settingsForm.ts";

// app FR-44, FR-45: « Plugins selo » of « Réglages », its versions and its projects' updates (`project` BR-44). Rendered
// under the app shell's quota question, which the shell itself cannot ask.
export function PluginVersionsPanel({ onClose }: { onClose: () => void }) {
  const versions = usePluginVersionsQuery();
  const cliLaunch = useCliLaunchQuery();
  const updates = useSeloUpdate();
  const navigate = useNavigate();
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastId = useRef(0);
  const [refusals, setRefusals] = useState<Record<string, string>>({});
  const [isUpdatingAll, setUpdatingAll] = useState(false);
  const block = newSessionBlock(cliLaunch.data, cliLaunch.isError || cliLaunch.failureCount > 0);
  const record = (projectId: string, outcome: UpdateOutcome) => setRefusals((was) => refusalsAfter(was, projectId, outcome));

  return (
    <>
      <PluginVersionsSection
        data={versions.data}
        error={versions.isError ? versions.error.message || t("settings.dialog.errorUnknown") : null}
        onCopy={copyText}
        updates={{
          starting: updates.starting,
          refusals,
          off: block && t(`sessions.new.${block}`),
          isUpdatingAll,
          viewOf: (p) => seloUpdateView({ sessionId: p.updateSessionId, isStarting: updates.starting.has(p.id), block }),
          onStart: (p) =>
            void updates.start(p.id).then((outcome) => {
              // Its toast says a refusal; the reason « Tout mettre à jour » left on the row is out of date.
              record(p.id, { sessionId: null });
              toastId.current += 1;
              setToast({ id: toastId.current, ...updateToastOf(p.name, outcome) });
            }),
          onStartAll: (projects) => {
            setUpdatingAll(true);
            void updates.startAll(projects, record).finally(() => setUpdatingAll(false));
          },
          onOpenSession: onClose,
        }}
      />
      {toast && (
        <ProjectToast
          key={toast.id}
          toast={toast}
          onOpenSession={(sessionId) => {
            onClose();
            void navigate(`/?session=${encodeURIComponent(sessionId)}`);
          }}
          onClose={() => setToast(null)}
        />
      )}
    </>
  );
}
