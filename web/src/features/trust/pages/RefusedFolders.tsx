import { useHideRefusedFolderMutation, useRefusedFoldersQuery } from "../data/useTrust.ts";
import { TrustNotice } from "../ui/TrustNotice.tsx";
import { sendAskingTrust, type RefusedFolder } from "../ui/trustStep.ts";
import { useTrustStep } from "./TrustStep.tsx";

// app FR-48: the shell's notice of the launches refused for trust; a failed read keeps what was last read.
export function RefusedFolders() {
  const query = useRefusedFoldersQuery();
  const hide = useHideRefusedFolderMutation();
  const { ask } = useTrustStep();
  const folders = query.data ?? [];
  // « Voir » starts nothing again: what it sends is a read, refused while the folder still waits, so that « Réessayer »
  // says whether Claude Code trusts it now.
  const see = (folder: RefusedFolder) => {
    const read = async () => {
      const { data } = await query.refetch();
      return data?.some((f) => f.id === folder.id) ? { error: { code: "folder_not_trusted", untrusted: folder } } : {};
    };
    void sendAskingTrust(read, ask);
  };
  return folders.length === 0 ? null : <TrustNotice folders={folders} onSee={see} onHide={(folder) => hide.mutate(folder.id)} />;
}
