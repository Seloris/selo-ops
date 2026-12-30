import { usePushMutation, usePushPreviewQuery, WorkbenchFailure } from "../data/useWorkbench.ts";
import { pushErrorText, pushToastOf } from "../ui/push.ts";
import { PushDialog, type PushFailure } from "../ui/PushDialog.tsx";

// `workbench` FR-87, FR-88: « Pousser {branche} », mounted while open, so that each opening asks the remote anew.
export function PushWindow({ projectId, branch, onDone, onClose }: { projectId: string; branch: string; onDone: (toast: string) => void; onClose: () => void }) {
  const preview = usePushPreviewQuery(projectId);
  const push = usePushMutation(projectId);
  const failureOf = (error: Error, isSent: boolean): PushFailure => {
    const { code, output } = error instanceof WorkbenchFailure ? error : { code: null, output: [] };
    return { text: pushErrorText(code, preview.data?.branch ?? branch, isSent), output };
  };
  // A list that cannot be read says its own reason; « La branche a changé depuis » waits for the new list.
  const failure = preview.isError ? failureOf(preview.error, false) : preview.data !== undefined && push.isError ? failureOf(push.error, true) : null;
  return (
    <PushDialog
      branch={branch}
      preview={preview.data}
      failure={failure}
      isPushing={push.isPending}
      onPush={({ branch: shown, commit, remote, address, remoteCommit }) => push.mutate({ branch: shown, commit, remote, address, remoteCommit }, { onSuccess: (result) => onDone(pushToastOf(result)) })}
      onCancel={onClose}
    />
  );
}
